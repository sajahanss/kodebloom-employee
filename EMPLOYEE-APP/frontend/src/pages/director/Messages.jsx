import React, {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from "react";
import axios from "axios";
import { useLocation } from "react-router-dom";
import { ThemeContext } from "../../context/ThemeContext";
import { getSocket } from "../../utils/socket";

// Format time HH:MM
const formatTime = (d = new Date()) =>
  d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

// Bubble component
const MessageBubble = ({ text, time, sender, theme }) => {
  const isMe = sender === "me";

  const bubbleClass = isMe
    ? theme === "dark"
      ? "bg-teal-600 text-white"
      : "bg-blue-600 text-white"
    : theme === "dark"
    ? "bg-slate-700 text-gray-100"
    : "bg-gray-100 text-gray-800";

  const timeClass = isMe
    ? "text-white/80"
    : theme === "dark"
    ? "text-gray-400"
    : "text-gray-500";

  return (
    <div className={`flex ${isMe ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[78%] rounded-2xl px-4 py-2 shadow ${bubbleClass}`}>
        <div className="whitespace-pre-wrap break-words">{text}</div>
        <div className={`text-[10px] mt-1 ${timeClass}`}>{time}</div>
      </div>
    </div>
  );
};

const Messenger = () => {
  const { theme } = useContext(ThemeContext);
  const location = useLocation();

  const user = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("users"));
    } catch {
      return null;
    }
  }, []);

  const meEmployeeId = user?.employeeId;

  const [contacts, setContacts] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(
    location.state?.conversationId || null
  );
  const [activeContact, setActiveContact] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const listRef = useRef(null);

  // Map message for UI
  const mapMessageToBubble = useCallback(
    (m) => ({
      id: m._id || Date.now(),
      sender:
        m.from && m.from._id && meEmployeeId &&
        String(m.from._id) === String(meEmployeeId)
          ? "me"
          : "other",
      text: m.text || m.content,
      time: m.createdAt ? formatTime(new Date(m.createdAt)) : formatTime(),
    }),
    [meEmployeeId]
  );

  // Load Contacts (ALL employees + conversation list)
  const loadContacts = useCallback(async () => {
    if (!meEmployeeId) return;

    try {
      const [contactRes, , allEmpRes] = await Promise.all([
        axios.get("http://localhost:5000/api/messages/contacts"),
        axios.get(`http://localhost:5000/api/employees/${meEmployeeId}`),
        axios.get("http://localhost:5000/api/employees"),
      ]);

      const fromServer = Array.isArray(contactRes.data) ? contactRes.data : [];
      const allEmployees = Array.isArray(allEmpRes.data) ? allEmpRes.data : [];

      const byOtherId = new Map();
      fromServer.forEach((c) => {
        if (c.otherEmployeeId) {
          byOtherId.set(String(c.otherEmployeeId), { ...c });
        }
      });

      const merged = [];

      // Add active conversations
      merged.push(...fromServer);

      // Add ALL employees (so list is complete)
      for (const emp of allEmployees) {
        if (String(emp._id) === String(meEmployeeId)) continue;

        if (!byOtherId.has(String(emp._id))) {
          merged.push({
            conversationId: null,
            otherEmployeeId: emp._id,
            otherName: emp.name,
            otherRole: emp.role,
            lastMessage: "",
            lastMessageAt: null,
            unreadCount: 0,
          });
        }
      }

      // Sort: unread first → then recent message
      merged.sort((a, b) => {
        if (b.unreadCount !== a.unreadCount)
          return b.unreadCount - a.unreadCount;

        const at = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
        const bt = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;

        return bt - at;
      });

      setContacts(merged);

      // Auto-select first if none selected yet
      if (!activeContact && merged.length > 0) {
        setActiveContact(merged[0]);
        setActiveConversationId(merged[0].conversationId || null);
      }
    } catch (err) {
      console.error(err);
      setError("Failed to load contacts");
    }
  }, [meEmployeeId, activeContact]);

  useEffect(() => {
    loadContacts();
  }, [loadContacts]);

  // Load messages for active conversation
  useEffect(() => {
    const fetchMessages = async () => {
      if (!activeConversationId) {
        setMessages([]);
        return;
      }

      setLoading(true);
      try {
        const res = await axios.get(
          `http://localhost:5000/api/messages/thread/${activeConversationId}`
        );
        setMessages(res.data.map(mapMessageToBubble));

        await axios.post(
          `http://localhost:5000/api/messages/${activeConversationId}/mark-seen`
        );
      } catch {
        setError("Failed to load messages");
      } finally {
        setLoading(false);
      }
    };
    fetchMessages();
  }, [activeConversationId, mapMessageToBubble]);

  // Auto scroll
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  // Sockets
  useEffect(() => {
    let socket;

    try {
      socket = getSocket();

      socket.on("message:new", async (payload) => {
        loadContacts(); // refresh unread + sorting

        if (
          activeConversationId &&
          String(payload.conversationId) === String(activeConversationId)
        ) {
          setMessages((prev) => [
            ...prev,
            mapMessageToBubble({ ...payload, from: { _id: payload.from } }),
          ]);

          await axios.post(
            `http://localhost:5000/api/messages/${payload.conversationId}/mark-seen`
          );
        }
      });

      socket.on("conversation:updated", loadContacts);

      return () => {
        socket.off("message:new");
        socket.off("conversation:updated");
      };
    } catch {}
  }, [activeConversationId, loadContacts, mapMessageToBubble]);

  // Send message
  const sendMessage = async () => {
    const trimmed = input.trim();
    if (!trimmed || !activeContact?.otherEmployeeId) return;

    setSending(true);

    const optimistic = {
      id: Date.now(),
      sender: "me",
      text: trimmed,
      time: formatTime(),
    };
    setMessages((prev) => [...prev, optimistic]);
    setInput("");

    try {
      const res = await axios.post("http://localhost:5000/api/messages", {
        toEmployeeId: activeContact.otherEmployeeId,
        text: trimmed,
      });

      if (!activeConversationId && res.data?.conversationId) {
        setActiveConversationId(res.data.conversationId);
        setActiveContact((prev) => ({
          ...prev,
          conversationId: res.data.conversationId,
        }));
      }
    } catch {
      setError("Failed to send message");
    } finally {
      setSending(false);
    }
  };

  // Enter to send
  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div className="p-4 sm:p-6">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <h2
          className={`text-xl font-bold ${
            theme === "dark" ? "text-gray-100" : "text-gray-800"
          }`}
        >
          Messenger
        </h2>

        {error && (
          <div className="text-red-500 text-sm my-2">{error}</div>
        )}

        <div className="rounded-lg shadow-lg border flex h-[70vh] overflow-hidden">
          {/* Sidebar */}
          <div
            className={`w-1/3 border-r overflow-y-auto ${
              theme === "dark"
                ? "bg-slate-900 border-slate-700"
                : "bg-gray-50 border-gray-200"
            }`}
          >
            {contacts.map((c) => {
              const isActive =
                activeContact &&
                String(activeContact.otherEmployeeId) ===
                  String(c.otherEmployeeId);

              return (
                <button
                  key={c.otherEmployeeId}
                  onClick={async () => {
                    setActiveConversationId(c.conversationId || null);
                    setActiveContact(c);
                    setMessages([]);

                    if (c.conversationId) {
                      await axios.post(
                        `http://localhost:5000/api/messages/${c.conversationId}/mark-seen`
                      );
                    }

                    loadContacts();
                  }}
                  className={`
                    w-full px-3 py-2 text-left border-b transition-colors
                    ${theme === "dark" ? "border-slate-800" : "border-gray-200"}
                    ${
                      isActive
                        ? theme === "dark"
                          ? "bg-slate-700"
                          : "bg-blue-100"
                        : theme === "dark"
                        ? "hover:bg-slate-800"
                        : "hover:bg-gray-200"
                    }
                  `}
                >
                  {/* TOP ROW */}
                  <div className="flex justify-between items-center">
                    <span
                      className={`
                        text-sm font-medium
                        ${
                          isActive
                            ? theme === "dark"
                              ? "text-white"
                              : "text-blue-900"
                            : theme === "dark"
                            ? "text-gray-100"
                            : "text-gray-800"
                        }
                      `}
                    >
                      {c.otherName}
                    </span>

                    <span
                      className={`
                        text-[10px]
                        ${
                          isActive
                            ? theme === "dark"
                              ? "text-gray-200"
                              : "text-blue-700"
                            : theme === "dark"
                            ? "text-gray-400"
                            : "text-gray-500"
                        }
                      `}
                    >
                      {c.lastMessageAt && formatTime(new Date(c.lastMessageAt))}
                    </span>
                  </div>

                  {/* BOTTOM ROW */}
                  <div className="flex justify-between items-center mt-1">
                    <span
                      className={`
                        text-xs truncate max-w-[80%]
                        ${
                          isActive
                            ? theme === "dark"
                              ? "text-gray-200"
                              : "text-blue-800"
                            : theme === "dark"
                            ? "text-gray-400"
                            : "text-gray-500"
                        }
                      `}
                    >
                      {c.lastMessage || `Chat with ${c.otherRole}`}
                    </span>

                    {c.unreadCount > 0 && (
                      <span
                        className={`
                          text-[10px] rounded-full min-w-[18px] h-[18px]
                          flex items-center justify-center
                          ${
                            isActive
                              ? theme === "dark"
                                ? "bg-teal-500 text-white"
                                : "bg-blue-700 text-white"
                              : "bg-green-600 text-white"
                          }
                        `}
                      >
                        {c.unreadCount}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Chat area */}
          <div className="flex-1 flex flex-col">
            {/* Top header */}
            <div className="px-4 py-3 border-b">
              <div className="font-semibold text-sm">
                {activeContact?.otherName || "Select a contact"}
              </div>
              <div className="text-xs text-gray-500">
                {activeContact
                  ? `Chat with ${activeContact.otherRole}`
                  : "Choose someone to start chatting"}
              </div>
            </div>

            {/* Messages */}
            <div ref={listRef} className="flex-1 overflow-y-auto p-4 space-y-3">
              {loading ? (
                <div className="text-center text-gray-500 text-xs">
                  Loading...
                </div>
              ) : messages.length === 0 ? (
                <div className="text-center text-gray-500 text-xs mt-4">
                  No messages yet.
                </div>
              ) : (
                messages.map((m) => (
                  <MessageBubble
                    key={m.id}
                    text={m.text}
                    time={m.time}
                    sender={m.sender}
                    theme={theme}
                  />
                ))
              )}
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="border-t px-3 py-3"
            >
              <div className="flex gap-2">
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  className="flex-1 resize-none border rounded px-3 py-2 text-sm"
                  placeholder="Type a message..."
                />

                <button
                  type="submit"
                  disabled={sending}
                  className="bg-blue-600 hover:bg-blue-700 text-white px-4 rounded"
                >
                  {sending ? "Sending..." : "Send"}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Messenger;
