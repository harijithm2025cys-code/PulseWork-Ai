import { useEffect, useMemo, useState } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { apiRequest } from "@/data/api";
import { btn, card, fieldClass, heading } from "@/theme";

const emptyForm = {
  name: "",
  email: "",
  department: "General",
  designation: "Member",
  status: "active",
  userId: "",
};

function EmployeeManagement() {
  const [employees, setEmployees] = useState([]);
  const [allEmployees, setAllEmployees] = useState([]);
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState("");
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("");
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [loadedQuery, setLoadedQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const query = useMemo(() => {
    const query = new URLSearchParams({ status: "all" });
    if (search.trim()) query.set("q", search.trim());
    if (department) query.set("department", department);
    return query.toString();
  }, [search, department]);
  const loading = loadedQuery !== query;

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest(`/employees?${query}`),
      apiRequest("/employees?status=all"),
      apiRequest("/admin/users"),
    ])
      .then(([{ employees: filtered }, { employees: all }, { users: accounts }]) => {
        if (!active) return;
        setError("");
        setEmployees(filtered);
        setAllEmployees(all);
        setUsers(accounts);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => { if (active) setLoadedQuery(query); });
    return () => { active = false; };
  }, [query]);

  const departments = useMemo(
    () => [...new Set(allEmployees.map((employee) => employee.department).filter(Boolean))].sort(),
    [allEmployees]
  );
  const linkedUser = users.find((user) => user.id === form.userId);

  const refreshEmployees = async () => {
    const [{ employees: filtered }, { employees: all }] = await Promise.all([
      apiRequest(`/employees?${query}`),
      apiRequest("/employees?status=all"),
    ]);
    setEmployees(filtered);
    setAllEmployees(all);
  };

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId("");
    setSelectedEmployee(null);
  };

  const editEmployee = (employee) => {
    setSelectedEmployee(employee);
    setEditingId(employee.id);
    setForm({
      name: employee.name,
      email: employee.email,
      department: employee.department || "General",
      designation: employee.designation || employee.role || "Member",
      status: employee.status || "active",
      userId: employee.userId || "",
    });
    setNotice("");
    setError("");
  };

  const saveEmployee = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    setSaving(true);
    const payload = { ...form, userId: form.userId || null };
    try {
      if (editingId) {
        await apiRequest(`/employees/${editingId}`, { method: "PATCH", body: JSON.stringify(payload) });
        setNotice("Employee updated.");
      } else {
        await apiRequest("/employees", { method: "POST", body: JSON.stringify(payload) });
        setNotice("Employee added.");
      }
      resetForm();
      await refreshEmployees();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const removeEmployee = async (employee) => {
    setError("");
    setNotice("");
    try {
      const { message } = await apiRequest(`/employees/${employee.id}`, { method: "DELETE" });
      setNotice(message);
      if (selectedEmployee?.id === employee.id) resetForm();
      await refreshEmployees();
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const updateField = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    if (name === "userId" && value) {
      const account = users.find((user) => user.id === value);
      if (account) setForm((current) => ({ ...current, userId: value, email: account.email, name: current.name || account.name }));
    }
  };

  return (
    <DashboardLayout title="Employee management" subtitle="Manage your workforce and connect employee accounts.">
      {error && <p role="alert" className="mb-4 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      {notice && <p role="status" className="mb-4 rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-200">{notice}</p>}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(19rem,0.8fr)]">
        <section className={`${card} p-6`}>
          <div className="mb-5 flex flex-wrap items-end gap-3">
            <label className="min-w-52 flex-1 text-sm text-mist/70">
              Search employees
              <input value={search} onChange={(event) => setSearch(event.target.value)} className={`${fieldClass} mt-2`} placeholder="Name, email or designation" />
            </label>
            <label className="w-full sm:w-56 text-sm text-mist/70">
              Department
              <select value={department} onChange={(event) => setDepartment(event.target.value)} className={`${fieldClass} mt-2`}>
                <option value="">All departments</option>
                {departments.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          </div>
          {loading ? (
            <p className="py-10 text-center text-mist/50">Loading employees...</p>
          ) : employees.length === 0 ? (
            <p className="py-10 text-center text-mist/50">No employees match this search.</p>
          ) : (
            <ul className="divide-y divide-mist/10">
              {employees.map((employee) => (
                <li key={employee.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <button type="button" onClick={() => setSelectedEmployee(employee)} className="min-w-0 flex-1 text-left">
                    <span className="block truncate font-semibold">{employee.name}</span>
                    <span className="block truncate text-sm text-mist/50">{employee.designation || employee.role} · {employee.department}</span>
                    <span className="block truncate text-xs text-mist/40">{employee.email} · {employee.status}</span>
                  </button>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => editEmployee(employee)} className={`${btn.base} ${btn.ghost} !px-3 !py-2`}>Edit</button>
                    <button type="button" onClick={() => removeEmployee(employee)} className={`${btn.base} ${btn.ghost} !px-3 !py-2 text-red-300`}>Delete</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {selectedEmployee && (
            <aside className="mt-5 rounded-2xl border border-mist/10 bg-ink-deep/60 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className={`font-semibold ${heading}`}>Employee details</h2>
                  <p className="mt-2">{selectedEmployee.name} · {selectedEmployee.designation || selectedEmployee.role}</p>
                  <p className="text-sm text-mist/60">{selectedEmployee.email} · {selectedEmployee.department} · {selectedEmployee.status}</p>
                  <p className="text-sm text-mist/50">{selectedEmployee.userId ? "Linked to a user account" : "No user account linked"}</p>
                </div>
                <button type="button" onClick={resetForm} className={`${btn.base} ${btn.ghost} !px-3 !py-2`}>Close</button>
              </div>
            </aside>
          )}
        </section>

        <section className={`${card} p-6`}>
          <h2 className={`mb-5 text-lg font-semibold ${heading}`}>{editingId ? "Edit employee" : "Add employee"}</h2>
          <form onSubmit={saveEmployee} className="space-y-4">
            <label className="block text-sm text-mist/70">
              Link user account (optional)
              <select name="userId" value={form.userId} onChange={updateField} className={`${fieldClass} mt-2`}>
                <option value="">No account linked</option>
                {users.filter((user) => user.isActive && (!employees.some((employee) => employee.userId === user.id && employee.id !== editingId) || user.id === form.userId))
                  .map((user) => <option key={user.id} value={user.id}>{user.name} · {user.email}</option>)}
              </select>
            </label>
            <label className="block text-sm text-mist/70">
              Name
              <input name="name" value={form.name} onChange={updateField} required minLength={2} maxLength={80} className={`${fieldClass} mt-2`} />
            </label>
            <label className="block text-sm text-mist/70">
              Email
              <input name="email" type="email" value={form.email} onChange={updateField} required className={`${fieldClass} mt-2`} />
            </label>
            {linkedUser && <p className="-mt-2 text-xs text-mist/50">The linked account email must match this employee email.</p>}
            <label className="block text-sm text-mist/70">
              Department
              <input name="department" value={form.department} onChange={updateField} maxLength={60} className={`${fieldClass} mt-2`} />
            </label>
            <label className="block text-sm text-mist/70">
              Designation
              <input name="designation" value={form.designation} onChange={updateField} maxLength={60} className={`${fieldClass} mt-2`} />
            </label>
            {editingId && (
              <label className="block text-sm text-mist/70">
                Status
                <select name="status" value={form.status} onChange={updateField} className={`${fieldClass} mt-2`}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </label>
            )}
            <button type="submit" disabled={saving} className={`${btn.base} ${btn.primary} w-full disabled:opacity-60`}>
              {saving ? "Saving..." : editingId ? "Save employee" : "Add employee"}
            </button>
            {editingId && <button type="button" onClick={resetForm} className={`${btn.base} ${btn.ghost} w-full`}>Cancel edit</button>}
          </form>
        </section>
      </div>
    </DashboardLayout>
  );
}

export default EmployeeManagement;
