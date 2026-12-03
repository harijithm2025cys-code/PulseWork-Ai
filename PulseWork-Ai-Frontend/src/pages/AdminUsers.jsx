import { useEffect, useState } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { apiRequest, getSession } from "@/data/api";
import { card, fieldClass, heading } from "@/theme";

function AdminUsers() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState("");
  const [statusUpdatingId, setStatusUpdatingId] = useState("");
  const [error, setError] = useState("");
  const currentUserId = getSession()?.user?.id;

  useEffect(() => {
    let active = true;
    apiRequest("/admin/users")
      .then(({ users: results }) => {
        if (active) setUsers(results);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const changeRole = async (id, role) => {
    setError("");
    setUpdatingId(id);
    try {
      const { user } = await apiRequest(`/admin/users/${id}/role`, {
        method: "PATCH",
        body: JSON.stringify({ role }),
      });
      setUsers((current) => current.map((item) => item.id === id ? user : item));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setUpdatingId("");
    }
  };

  const toggleStatus = async (user) => {
    setError("");
    setStatusUpdatingId(user.id);
    try {
      const { user: updatedUser } = await apiRequest(`/admin/users/${user.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !user.isActive }),
      });
      setUsers((current) => current.map((item) => item.id === user.id ? updatedUser : item));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setStatusUpdatingId("");
    }
  };

  return (
    <DashboardLayout title="User management" subtitle="Assign admin access to trusted accounts.">
      <section className={`${card} p-6`}>
        <h2 className={`mb-2 text-lg font-semibold ${heading}`}>Accounts</h2>
        <p className="mb-5 text-sm text-mist/50">New registrations receive the User role. Role and account status changes apply on the next API request.</p>
        {error && <p role="alert" className="mb-4 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
        {loading ? (
          <p className="py-8 text-center text-mist/50">Loading users...</p>
        ) : users.length === 0 ? (
          <p className="py-8 text-center text-mist/50">No user accounts found.</p>
        ) : (
          <ul className="divide-y divide-mist/10">
            {users.map((user) => (
              <li key={user.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
                <div className="min-w-0">
                  <p className="truncate font-medium">{user.name}</p>
                  <p className="truncate text-sm text-mist/50">{user.email} · {user.isActive === false ? "Disabled" : "Active"}</p>
                </div>
                <div className="flex items-center gap-3">
                  <select
                    aria-label={`Role for ${user.name}`}
                    className={`${fieldClass} w-36`}
                    value={user.role}
                    disabled={updatingId === user.id || user.id === currentUserId}
                    onChange={(event) => changeRole(user.id, event.target.value)}
                  >
                    <option value="user">User</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button type="button" disabled={statusUpdatingId === user.id || user.id === currentUserId}
                    onClick={() => toggleStatus(user)}
                    className="rounded-lg border border-mist/15 px-3 py-2 text-sm disabled:opacity-50">
                    {statusUpdatingId === user.id ? "Saving..." : user.isActive === false ? "Enable" : "Disable"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </DashboardLayout>
  );
}

export default AdminUsers;
