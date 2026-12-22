import { useState } from "react";
import { useApp } from "../../context/AppContext.jsx";
import { usePagination, Pagination } from "../common/Pagination.jsx";
import { KeyRound, Plus, Pencil, Trash2, X, Users, AlertTriangle } from "lucide-react";

const emptyForm = {
 name: "",
 role: "Cashier",
 email: "",
 phone: "",
 status: "active",
 password: "",
};

function Employees() {
 const {
 t,
 employees,
 addEmployee,
 updateEmployee,
 updateEmployeePassword,
 deleteEmployee,
 showSuccess,
 showError,
 } = useApp();

 const [showModal, setShowModal] = useState(false);
 const [editingId, setEditingId] = useState(null);
 const [form, setForm] = useState(emptyForm);
 const [deleteId, setDeleteId] = useState(null);
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState(null);

 // Password modal state
 const [passwordEmployee, setPasswordEmployee] = useState(null);
 const [passwordForm, setPasswordForm] = useState({
 newPassword: "",
 confirmPassword: "",
 currentPassword: "", // only shown when Firestore has no stored password
 });
 const [needsCurrentPassword, setNeedsCurrentPassword] = useState(false);

 const pager = usePagination(employees, 9);
 const [wrongCurrentPassword, setWrongCurrentPassword] = useState(false);

 // ── Add / Edit ──────────────────────────────────────────────────────────────

 const openAdd = () => {
 setEditingId(null);
 setForm(emptyForm);
 setError(null);
 setShowModal(true);
 };

 const openEdit = (emp) => {
 setEditingId(emp.id);
 setForm({
 name: emp.name,
 role: emp.role,
 email: emp.email,
 phone: emp.phone,
 status: emp.status,
 password: "",
 });
 setError(null);
 setShowModal(true);
 };

 const handleSave = async () => {
 if (!form.name.trim()) {
 setError("Employee name is required.");
 showError("Employee name is required.");
 return;
 }
 setSaving(true);
 setError(null);
 try {
 if (editingId) {
 await updateEmployee(editingId, form);
 showSuccess("Employee updated successfully");
 setShowModal(false);
 } else {
 await addEmployee(form);
 showSuccess("Employee added successfully");
 setShowModal(false);
 }
 } catch (err) {
 const message = err instanceof Error ? err.message : "Unable to save employee.";
 setError(message);
 showError(message);
 } finally {
 setSaving(false);
 }
 };

 // ── Password ────────────────────────────────────────────────────────────────

 const openPasswordModal = (emp) => {
 setPasswordEmployee(emp);
 setPasswordForm({ newPassword: "", confirmPassword: "", currentPassword: "" });
 setNeedsCurrentPassword(false);
 setWrongCurrentPassword(false);
 setError(null);
 };

const handlePasswordSave = async () => {
 if (!passwordEmployee) return;

 const { newPassword, confirmPassword, currentPassword } = passwordForm;

 if (!currentPassword) {
 setError("Current password is required.");
 return;
 }
 if (!newPassword) {
 setError("New password is required.");
 return;
 }
 if (newPassword.length < 6) {
 setError("Password must be at least 6 characters.");
 return;
 }
 if (newPassword !== confirmPassword) {
 setError("Passwords do not match.");
 return;
 }

 setSaving(true);
 setError(null);
 setWrongCurrentPassword(false);

 try {
 await updateEmployeePassword(passwordEmployee.id, newPassword, currentPassword);
 showSuccess("Password updated successfully");
 setPasswordEmployee(null);
 } catch (err) {
 if (err.message === "WRONG_CURRENT_PASSWORD") {
 setWrongCurrentPassword(true);
 setError("The current password you entered is incorrect. Please try again.");
 } else {
 setError(err.message || "Unable to update password.");
 showError(err.message || "Unable to update password.");
 }
 } finally {
 setSaving(false);
 }
};

 // ── Delete ──────────────────────────────────────────────────────────────────

 const handleDelete = async (id) => {
 setSaving(true);
 setError(null);
 try {
 await deleteEmployee(id);
 setDeleteId(null);
 } catch (err) {
 const message = err instanceof Error ? err.message : "Unable to delete employee.";
 setError(message);
 showError(message);
 } finally {
 setSaving(false);
 }
 };

 // ── Render ──────────────────────────────────────────────────────────────────

 return (
 <div className="space-y-5">
 {/* Header */}
 <div className="flex items-center justify-between flex-wrap gap-3">
 <h1 className="text-xl sm:text-2xl font-bold text-gray-800">{t("employees")}</h1>
 <button
 onClick={openAdd}
 className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-xl font-semibold transition-colors shadow-sm"
 >
 <Plus size={18} />
 {t("addEmployee")}
 </button>
 </div>

 {error && !showModal && !passwordEmployee && !deleteId && (
 <div className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-600">
 {error}
 </div>
 )}

 {/* Employee Cards */}
 <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
 {employees.length === 0 ? (
 <div className="col-span-full text-center py-20 text-gray-400">
 <Users size={48} className="mx-auto mb-3 opacity-30" />
 <p>No employees found</p>
 <p className="text-sm mt-1">Add an employee to get started.</p>
 </div>
 ) : (
 pager.pageItems.map((emp) => (
 <div
 key={emp.id}
 className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100"
 >
 <div className="flex items-start justify-between mb-3">
 <div className="w-12 h-12 bg-emerald-100 rounded-xl flex items-center justify-center">
 <Users size={22} className="text-emerald-600" />
 </div>
 <span
 className={`px-2.5 py-1 rounded-full text-xs font-medium ${
 emp.status === "active"
 ? "bg-emerald-100 text-emerald-600"
 : "bg-gray-100 text-gray-500"
 }`}
 >
 {emp.status === "active" ? t("active") : t("inactive")}
 </span>
 </div>
 <p className="font-bold text-gray-800">{emp.name}</p>
 <p className="text-sm text-emerald-600 font-medium mb-2">{emp.role}</p>
 <p className="text-sm text-gray-500">{emp.email}</p>
 <p className="text-sm text-gray-500">{emp.phone}</p>
 <p className="mt-2 font-mono text-xs text-gray-400">ID: {emp.id}</p>
 <div className="flex gap-2 mt-4">
 <button
 onClick={() => openEdit(emp)}
 className="flex-1 flex items-center justify-center gap-1 py-2 text-blue-600 border border-blue-200 rounded-lg hover:bg-blue-50 text-sm font-medium transition-colors"
 >
 <Pencil size={14} />
 {t("edit")}
 </button>
 <button
 onClick={() => openPasswordModal(emp)}
 className="flex-1 flex items-center justify-center gap-1 py-2 text-amber-600 border border-amber-200 rounded-lg hover:bg-amber-50 text-sm font-medium transition-colors"
 >
 <KeyRound size={14} />
 Password
 </button>
 <button
 onClick={() => setDeleteId(emp.id)}
 className="flex-1 flex items-center justify-center gap-1 py-2 text-red-500 border border-red-200 rounded-lg hover:bg-red-50 text-sm font-medium transition-colors"
 >
 <Trash2 size={14} />
 {t("delete")}
 </button>
 </div>
 </div>
 ))
 )}
 </div>
 <Pagination
 page={pager.page}
 totalPages={pager.totalPages}
 from={pager.from}
 to={pager.to}
 total={pager.total}
 onChange={pager.setPage}
 className="bg-white rounded-2xl border border-gray-100 shadow-sm mt-4"
 />

 {/* ── Add / Edit Modal ── */}
 {showModal && (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-4 sm:p-6">
 <div className="flex items-center justify-between mb-5">
 <h2 className="text-xl font-bold text-gray-800">
 {editingId ? t("edit") : t("addEmployee")}
 </h2>
 <button onClick={() => setShowModal(false)} className="p-2 hover:bg-gray-100 rounded-lg">
 <X size={20} />
 </button>
 </div>

 {error && (
 <div className="mb-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-600">
 {error}
 </div>
 )}

 <div className="space-y-4">
 {[
 { label: t("employeeName"), key: "name", type: "text" },
 { label: t("role"), key: "role", type: "text" },
 { label: t("email"), key: "email", type: "email" },
 { label: t("phone"), key: "phone", type: "tel" },
 ].map(({ label, key, type }) => (
 <div key={key}>
 <label className="block text-sm font-semibold text-gray-700 mb-1">{label}</label>
 <input
 type={type}
 value={form[key]}
 onChange={(e) => setForm({ ...form, [key]: e.target.value })}
 className="w-full px-4 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:outline-none"
 />
 </div>
 ))}

 {!editingId && (
 <div>
 <label className="block text-sm font-semibold text-gray-700 mb-1">
 {t("password")} *
 </label>
 <input
 type="password"
 value={form.password}
 onChange={(e) => setForm({ ...form, password: e.target.value })}
 className="w-full px-4 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:outline-none"
 placeholder="Minimum 6 characters"
 />
 </div>
 )}

 <div>
 <label className="block text-sm font-semibold text-gray-700 mb-1">{t("status")}</label>
 <select
 value={form.status}
 onChange={(e) => setForm({ ...form, status: e.target.value })}
 className="w-full px-4 py-2.5 border border-gray-200 rounded-xl focus:border-emerald-500 focus:outline-none"
 >
 <option value="active">{t("active")}</option>
 <option value="inactive">{t("inactive")}</option>
 </select>
 </div>
 </div>

 <div className="flex gap-3 mt-6">
 <button
 onClick={() => setShowModal(false)}
 className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50"
 >
 {t("cancel")}
 </button>
 <button
 onClick={handleSave}
 disabled={saving}
 className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white rounded-xl font-semibold transition-colors"
 >
 {saving ? "Saving..." : t("save")}
 </button>
 </div>
 </div>
 </div>
 )}

 {/* ── Password Modal ── */}
 {passwordEmployee && (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-4 sm:p-6">
 <div className="flex items-center justify-between mb-5">
 <div>
 <h2 className="text-xl font-bold text-gray-800">Update Password</h2>
 <p className="text-sm text-gray-500">{passwordEmployee.name}</p>
 </div>
 <button
 onClick={() => setPasswordEmployee(null)}
 className="p-2 hover:bg-gray-100 rounded-lg"
 >
 <X size={20} />
 </button>
 </div>

 {/* Error / guidance banner */}
 {error && (
 <div
 className={`mb-4 rounded-xl border px-4 py-3 text-sm font-medium flex gap-2 items-start ${
 needsCurrentPassword
 ? "border-amber-200 bg-amber-50 text-amber-700"
 : "border-red-100 bg-red-50 text-red-600"
 }`}
 >
 <AlertTriangle size={16} className="mt-0.5 shrink-0" />
 <span>{error}</span>
 </div>
 )}

 <div className="space-y-4">
 {/* Always show current password field */}
 <div>
 <label className="block text-sm font-semibold text-gray-700 mb-1">
 Current Password *
 </label>
 <input
 type="password"
 value={passwordForm.currentPassword}
 onChange={(e) =>
 setPasswordForm({ ...passwordForm, currentPassword: e.target.value })
 }
 className={`w-full px-4 py-2.5 border rounded-xl focus:outline-none ${
 wrongCurrentPassword
 ? "border-red-400 focus:border-red-500"
 : "border-gray-200 focus:border-amber-500"
 }`}
 placeholder="Employee's current password"
 />
 {wrongCurrentPassword && (
 <p className="mt-1 text-xs text-red-500">
 Incorrect — check the password and try again.
 </p>
 )}
 </div>

 <div>
 <label className="block text-sm font-semibold text-gray-700 mb-1">
 New Password *
 </label>
 <input
 type="password"
 value={passwordForm.newPassword}
 onChange={(e) =>
 setPasswordForm({ ...passwordForm, newPassword: e.target.value })
 }
 className="w-full px-4 py-2.5 border border-gray-200 rounded-xl focus:border-amber-500 focus:outline-none"
 placeholder="Minimum 6 characters"
 />
 </div>

 <div>
 <label className="block text-sm font-semibold text-gray-700 mb-1">
 Confirm Password *
 </label>
 <input
 type="password"
 value={passwordForm.confirmPassword}
 onChange={(e) =>
 setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })
 }
 className="w-full px-4 py-2.5 border border-gray-200 rounded-xl focus:border-amber-500 focus:outline-none"
 placeholder="Re-enter new password"
 />
 </div>
</div>

 <div className="flex gap-3 mt-6">
 <button
 onClick={() => setPasswordEmployee(null)}
 className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50"
 >
 {t("cancel")}
 </button>
 <button
 onClick={handlePasswordSave}
 disabled={saving}
 className="flex-1 py-3 bg-amber-600 hover:bg-amber-700 disabled:bg-gray-300 text-white rounded-xl font-semibold transition-colors"
 >
 {saving ? "Updating..." : "Update Password"}
 </button>
 </div>
 </div>
 </div>
 )}

 {/* ── Delete Confirm Modal ── */}
 {deleteId && (
 <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
 <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-4 sm:p-6 text-center">
 <Trash2 size={40} className="text-red-500 mx-auto mb-3" />
 <h2 className="text-xl font-bold text-gray-800 mb-2">Remove Employee?</h2>
 <p className="text-gray-500 mb-6">This action cannot be undone.</p>
 <div className="flex gap-3">
 <button
 onClick={() => setDeleteId(null)}
 className="flex-1 py-3 border border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50"
 >
 {t("cancel")}
 </button>
 <button
 onClick={() => handleDelete(deleteId)}
 disabled={saving}
 className="flex-1 py-3 bg-red-500 hover:bg-red-600 disabled:bg-gray-300 text-white rounded-xl font-semibold"
 >
 {saving ? "Deleting..." : t("delete")}
 </button>
 </div>
 </div>
 </div>
 )}
 </div>
 );
}

export { Employees };