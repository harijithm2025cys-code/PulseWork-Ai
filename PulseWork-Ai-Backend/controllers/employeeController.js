import Employee from "../model/employee.js";

// GET /api/employees  (fills the "Assigned employee" dropdown)
export async function listEmployees(_req, res) {
  res.json({ employees: await Employee.find().sort({ name: 1 }) });
}

// POST /api/employees
export async function createEmployee(req, res) {
  res.status(201).json({ employee: await Employee.create(req.body) });
}

// PATCH /api/employees/:id
export async function updateEmployee(req, res) {
  const employee = await Employee.findByIdAndUpdate(req.params.id, req.body, { returnDocument: "after", runValidators: true });
  if (!employee) return res.status(404).json({ message: "Employee not found" });
  res.json({ employee });
}

// DELETE /api/employees/:id
export async function deleteEmployee(req, res) {
  const employee = await Employee.findByIdAndDelete(req.params.id);
  if (!employee) return res.status(404).json({ message: "Employee not found" });
  res.json({ message: "Employee deleted" });
}
