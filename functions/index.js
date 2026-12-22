// functions/index.js
const { onCall } = require("firebase-functions/v2/https");
const { getAuth } = require("firebase-admin/auth");

exports.updateEmployeePassword = onCall(async (request) => {
  const { uid, password } = request.data;
  await getAuth().updateUser(uid, { password });
  return { success: true };
});
