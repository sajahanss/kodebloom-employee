import React, { useEffect, useState, useContext } from "react";
import axios from "axios";
import { ThemeContext } from "../../context/ThemeContext";

const AnnouncementPage = () => {
  const { theme } = useContext(ThemeContext);

  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const fetchAnnouncements = async () => {
      try {
        const res = await axios.get("http://localhost:5000/api/announcements");
        const data = Array.isArray(res.data) ? res.data : [];

        // Sort newest → oldest
        data.sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );

        setAnnouncements(data);
      } catch (err) {
        setError("Failed to load announcements");
      } finally {
        setLoading(false);
      }
    };

    fetchAnnouncements();
  }, []);

  // Format dates
  const formatDate = (date) =>
    new Date(date).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  // FILTER ANNOUNCEMENTS FOR EMPLOYEES
  const filteredAnnouncements = announcements.filter(
    (itm) => itm.department === "project managers" || itm.department === "all"
  );

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto">

      {/* Page Title */}
      <h1
        className={`text-xl font-bold mb-2 ${
          theme === "dark" ? "text-gray-100" : "text-gray-800"
        }`}
      >
        Announcements
      </h1>

      <div
        className={`h-1 w-24 rounded mb-4 ${
          theme === "dark" ? "bg-teal-500" : "bg-blue-600"
        }`}
      ></div>

      {/* Error */}
      {error && (
        <div
          className={`px-3 py-2 mb-3 rounded text-sm ${
            theme === "dark"
              ? "bg-red-900/40 text-red-300"
              : "bg-red-100 text-red-700"
          }`}
        >
          {error}
        </div>
      )}

      {/* Loading */}
      {loading ? (
        <div
          className={`text-center mt-10 text-sm ${
            theme === "dark" ? "text-gray-400" : "text-gray-600"
          }`}
        >
          Loading announcements...
        </div>
      ) : filteredAnnouncements.length === 0 ? (
        <div
          className={`text-center mt-10 text-sm ${
            theme === "dark" ? "text-gray-500" : "text-gray-600"
          }`}
        >
          No announcements available.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredAnnouncements.map((a) => (
            <div
              key={a._id}
              className={`p-4 rounded-lg shadow border ${
                theme === "dark"
                  ? "bg-slate-800 border-slate-700 text-gray-100"
                  : "bg-white border-gray-200 text-gray-800"
              }`}
            >
              {/* Title + Department */}
              <div className="flex justify-between items-center mb-1">
                <h2 className="text-lg font-semibold">{a.title}</h2>
                <span
                  className={`text-xs px-2 py-1 rounded ${
                    theme === "dark"
                      ? "bg-slate-700 text-gray-300"
                      : "bg-gray-100 text-gray-600"
                  }`}
                >
                  {a.department}
                </span>
              </div>

              {/* Message */}
              <p className="text-sm opacity-80 mb-2">{a.message}</p>

              {/* Date */}
              <div className="text-[11px] opacity-60">
                Posted on: {formatDate(a.createdAt)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default AnnouncementPage;
