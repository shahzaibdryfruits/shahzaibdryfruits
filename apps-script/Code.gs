// Paste this whole file into the Google Sheet's Extensions > Apps Script
// editor, replacing whatever is there, then run "Install Automatic Triggers".
//
// ── What this does ────────────────────────────────────────────────────────
// Nothing in the app is ever hard-deleted by a user. Deleting stamps
// deletedAt/deletedBy on the document; it drops out of every list but stays
// restorable from the in-app Recycle Bin for 60 days.
//
// This script is the archive and the reaper:
//
//   archiveNewDeletions()  — every ~15 min. Finds anything newly soft-deleted
//   across all collections and appends it to the month tab it was deleted in
//   ("2026-08"), then marks it archived so it is never logged twice.
//
//   purgeExpiredRecords()  — daily. Permanently removes from Firestore
//   anything soft-deleted more than 60 days ago, plus receipts older than 60
//   days regardless of deletion (they age out on their own). Archives first
//   as a safety net — nothing is ever deleted without a sheet copy.
//
// Sheet rows are NEVER deleted or overwritten. Firestore is what expires; the
// sheet is permanent. "Restore Selected Row" rebuilds the document from the
// row's JSON, and works from any month tab because it reads the Type column.
//
// ── Auth ──────────────────────────────────────────────────────────────────
// Runs as whichever Google account authorises it. That account needs
// read/write access to Firestore on the project below (Firebase Console →
// Project Settings → Users and permissions → add as Editor).

// Set FIREBASE_PROJECT_ID in Apps Script > Project Settings > Script properties.
var PROJECT_ID = PropertiesService.getScriptProperties().getProperty("FIREBASE_PROJECT_ID") || "";
var RETENTION_DAYS = 60;
var BASE_URL = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID + "/databases/(default)/documents";

var SUMMARY_TAB = "Summary";
var HEADER = [
  "Deleted At", "Type", "Record ID", "Label", "Amount",
  "Deleted By", "Stage", "Data (JSON)", "Restored"
];

// Every soft-deletable collection. `label` and `amount` decide how a record of
// each type is described in the sheet, so a human can scan a month tab without
// opening any JSON.
var TYPES = [
  {
    type: "customer", collection: "customers",
    label: function (d) { return d.name || ""; },
    amount: function (d) { return d.remainingLoan || 0; }
  },
  {
    type: "product", collection: "products",
    label: function (d) { return d.name || ""; },
    amount: function (d) { return d.stock || d.itemQuantity || 0; }
  },
  {
    type: "receipt", collection: "receipts",
    label: function (d) { return d.billNumber != null ? "Bill #" + d.billNumber : (d.customerName || ""); },
    amount: function (d) { return d.total || 0; }
  },
  {
    type: "employee", collection: "employees",
    label: function (d) { return d.name || ""; },
    amount: function () { return 0; }
  },
  {
    type: "return", collection: "returns",
    label: function (d) { return d.receiptId ? "Return on " + d.receiptId : ""; },
    amount: function (d) { return d.returnTotal || d.total || 0; }
  },
  {
    type: "borrowedLoan", collection: "borrowedLoans",
    label: function (d) { return d.lenderName || ""; },
    amount: function (d) { return d.remainingAmount || d.amount || 0; },
    // A borrowed loan's repayment history lives in sub-collections, which a
    // single sheet row can't hold on its own. These are pulled into the JSON
    // on archive and written back out on restore, so a purged loan still comes
    // back complete rather than as an empty shell.
    subcollections: ["repayments", "borrowings"]
  }
];

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("POS Tools")
    .addItem("Archive New Deletions Now", "archiveNewDeletions")
    .addItem("Run 60-Day Purge Now", "purgeExpiredRecords")
    .addItem("Restore Selected Row", "restoreSelectedRow")
    .addSeparator()
    .addItem("Rebuild Summary", "rebuildSummary")
    .addItem("Install Automatic Triggers (one-time)", "installTriggers")
    .addItem("Backfill Sales Summaries (one-time)", "backfillSalesSummaries")
    .addToUi();
}

function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var fn = t.getHandlerFunction();
    if (fn === "archiveNewDeletions" || fn === "purgeExpiredRecords" || fn === "logNewCustomerDeletions") {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger("archiveNewDeletions").timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger("purgeExpiredRecords").timeBased().everyDays(1).atHour(3).create();
  SpreadsheetApp.getUi().alert("Scheduled: archive every 15 min, permanent purge daily at ~3am.");
}

// ── Job 1: archive anything newly soft-deleted ─────────────────────────────

function archiveNewDeletions() {
  var nowIso = new Date().toISOString();
  TYPES.forEach(function (spec) {
    // deletedAt <= now matches everything currently soft-deleted. Firestore
    // excludes docs where the field is null or absent from range comparisons,
    // so live records never appear here.
    queryBefore_(spec.collection, "deletedAt", nowIso).forEach(function (doc) {
      var data = fieldsToJs_(doc.fields || {});
      if (data.sheetArchivedAt) return; // already archived — never duplicate
      archiveDoc_(spec, doc.name, data, "soft-delete");
    });
  });
}

function archiveDoc_(spec, docName, data, stage) {
  var id = docName.split("/").pop();
  var deletedAt = data.deletedAt || new Date().toISOString();

  // Pull any sub-collections into the archived JSON under a reserved key, so
  // the sheet row is a complete copy of the record and not just its top level.
  if (spec.subcollections && spec.subcollections.length) {
    var nested = {};
    spec.subcollections.forEach(function (name) {
      nested[name] = listSubcollection_(docName, name);
    });
    data = cloneWith_(data, "_subcollections", nested);
  }

  appendRow_(monthTabFor_(deletedAt), [
    deletedAt,
    spec.type,
    id,
    spec.label(data),
    String(spec.amount(data)),
    data.deletedBy || "",
    stage,
    JSON.stringify(data),
    ""
  ]);
  // Stamp the document so the next run skips it. Uses an updateMask so only
  // this one field is written and nothing else on the record is touched.
  firestoreFetch_(
    "PATCH",
    "https://firestore.googleapis.com/v1/" + docName + "?updateMask.fieldPaths=sheetArchivedAt",
    { fields: { sheetArchivedAt: { timestampValue: new Date().toISOString() } } }
  );
}

// ── Job 2: permanently remove anything past its window ─────────────────────

function purgeExpiredRecords() {
  var cutoffIso = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  TYPES.forEach(function (spec) {
    queryBefore_(spec.collection, "deletedAt", cutoffIso).forEach(function (doc) {
      var data = fieldsToJs_(doc.fields || {});
      // Safety net: never let a permanent delete happen without a sheet copy,
      // even if the 15-minute archive job somehow missed this record.
      if (!data.sheetArchivedAt) archiveDoc_(spec, doc.name, data, "purge (unarchived)");
      deleteSubcollections_(doc.name, spec.subcollections);
      firestoreFetch_("DELETE", "https://firestore.googleapis.com/v1/" + doc.name);
    });
  });

  ageOutOldReceipts_(cutoffIso);
  rebuildSummary();
}

// Receipts age out on their own — they are only the operational window for
// reprints and returns, and the customer's bills[] keeps the loan history.
//
// This is stage ONE of two: at 60 days old a receipt is SOFT-deleted, exactly
// as if someone had deleted it by hand. It leaves the active list, gets
// archived to the month tab, and shows in the Recycle Bin — still restorable.
// The loop above then removes it for good once it has sat there 60 days, so
// every record in this system gets the same 60-day grace regardless of whether
// a person or the clock deleted it.
function ageOutOldReceipts_(cutoffIso) {
  var spec = specFor_("receipt");
  queryBefore_("receipts", "createdAt", cutoffIso).forEach(function (doc) {
    var data = fieldsToJs_(doc.fields || {});
    // Already in the bin — the purge loop owns it from here.
    if (data.deletedAt) return;
    // A receipt restored from the sheet keeps its original date so its real
    // transaction date stays accurate; without this it would look expired
    // again on the very next run and be pulled straight back out.
    if (data.restoredFrom === "google-sheet") return;

    var deletedAt = new Date().toISOString();
    firestoreFetch_(
      "PATCH",
      "https://firestore.googleapis.com/v1/" + doc.name +
        "?updateMask.fieldPaths=deletedAt&updateMask.fieldPaths=deletedBy",
      {
        fields: {
          deletedAt: { timestampValue: deletedAt },
          deletedBy: { stringValue: "60-day auto age-out" }
        }
      }
    );
    data.deletedAt = deletedAt;
    data.deletedBy = "60-day auto age-out";
    archiveDoc_(spec, doc.name, data, "60-day age-out");
  });
}

function specFor_(type) {
  for (var i = 0; i < TYPES.length; i++) if (TYPES[i].type === type) return TYPES[i];
  return null;
}

// Read every document in one sub-collection, keeping each document's id so a
// restore can put it back at the same path.
function listSubcollection_(parentDocName, name) {
  var url = "https://firestore.googleapis.com/v1/" + parentDocName + "/" + name + "?pageSize=300";
  var out = [];
  var pageToken = null;
  do {
    var page = firestoreFetch_("GET", url + (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : ""));
    (page.documents || []).forEach(function (doc) {
      var entry = fieldsToJs_(doc.fields || {});
      entry._id = doc.name.split("/").pop();
      out.push(entry);
    });
    pageToken = page.nextPageToken;
  } while (pageToken);
  return out;
}

// Firestore does not cascade: deleting a parent leaves its sub-collections
// behind as orphans that nothing can reach. Clear them first.
function deleteSubcollections_(parentDocName, names) {
  (names || []).forEach(function (name) {
    listSubcollection_(parentDocName, name).forEach(function (entry) {
      firestoreFetch_("DELETE", "https://firestore.googleapis.com/v1/" + parentDocName + "/" + name + "/" + entry._id);
    });
  });
}

// Shallow copy with one extra key — avoids mutating the caller's object.
function cloneWith_(obj, key, value) {
  var copy = {};
  Object.keys(obj).forEach(function (k) { copy[k] = obj[k]; });
  copy[key] = value;
  return copy;
}

// ── Restore ────────────────────────────────────────────────────────────────

function restoreSelectedRow() {
  var ui = SpreadsheetApp.getUi();
  var sheet = SpreadsheetApp.getActiveSheet();
  if (!/^\d{4}-\d{2}$/.test(sheet.getName())) {
    ui.alert("Open a month tab (for example 2026-08) and select the row to restore.");
    return;
  }

  var row = sheet.getActiveCell().getRow();
  if (row <= 1) {
    ui.alert("Select a data row, not the header.");
    return;
  }

  var values = sheet.getRange(row, 1, 1, HEADER.length).getValues()[0];
  var type = String(values[1] || "").trim();
  var id = String(values[2] || "").trim();
  var rawJson = String(values[7] || "").trim();
  var spec = specFor_(type);

  if (!spec || !id || !rawJson) {
    ui.alert("This row is missing its Type, Record ID or JSON — it can't be restored.");
    return;
  }

  var data;
  try {
    data = JSON.parse(rawJson);
  } catch (e) {
    ui.alert("Couldn't read the Data (JSON) column: " + e.message);
    return;
  }

  if (ui.alert("Restore " + type + " " + id + "?", ui.ButtonSet.YES_NO) !== ui.Button.YES) return;

  // Held aside: sub-collection documents live at their own paths, so they are
  // written separately after the parent rather than as fields on it.
  var nested = data._subcollections || {};
  delete data._subcollections;
  delete data.deletedAt;
  delete data.deletedBy;
  delete data.sheetArchivedAt;
  data.restoredAt = new Date().toISOString();
  data.restoredFrom = "google-sheet";

  var parentPath = BASE_URL + "/" + spec.collection + "/" + encodeURIComponent(id);
  // PATCH with no updateMask writes the whole document, recreating it if the
  // 60-day purge already removed it.
  firestoreFetch_("PATCH", parentPath, { fields: jsToFields_(data) });

  var restoredChildren = 0;
  Object.keys(nested).forEach(function (name) {
    (nested[name] || []).forEach(function (entry) {
      var childId = entry._id;
      var payload = {};
      Object.keys(entry).forEach(function (k) { if (k !== "_id") payload[k] = entry[k]; });
      if (!childId) return;
      firestoreFetch_(
        "PATCH",
        parentPath + "/" + name + "/" + encodeURIComponent(childId),
        { fields: jsToFields_(payload) }
      );
      restoredChildren++;
    });
  });

  sheet.getRange(row, 9).setValue("Restored " + new Date().toISOString());
  ui.alert(
    restoredChildren
      ? "Restored, including " + restoredChildren + " repayment/borrowing records."
      : "Restored."
  );
}

// ── Summary tab ────────────────────────────────────────────────────────────

// A month-by-type count so you can see at a glance where deletions happened
// without opening twelve tabs.
function rebuildSummary() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var counts = {};
  var months = [];

  ss.getSheets().forEach(function (sheet) {
    var name = sheet.getName();
    if (!/^\d{4}-\d{2}$/.test(name)) return;
    months.push(name);
    counts[name] = {};
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return;
    sheet.getRange(2, 2, lastRow - 1, 1).getValues().forEach(function (r) {
      var type = String(r[0] || "").trim();
      if (type) counts[name][type] = (counts[name][type] || 0) + 1;
    });
  });

  months.sort().reverse();
  var types = TYPES.map(function (t) { return t.type; });

  var summary = ss.getSheetByName(SUMMARY_TAB) || ss.insertSheet(SUMMARY_TAB, 0);
  summary.clear();
  summary.appendRow(["Month"].concat(types).concat(["Total"]));
  summary.setFrozenRows(1);

  months.forEach(function (month) {
    var row = [month];
    var total = 0;
    types.forEach(function (type) {
      var n = counts[month][type] || 0;
      total += n;
      row.push(n);
    });
    row.push(total);
    summary.appendRow(row);
  });

  if (!months.length) summary.appendRow(["No deletions archived yet"]);
}

// ── Sheet helpers ──────────────────────────────────────────────────────────

// One tab per calendar month the deletion happened in — "what did we delete in
// August" is then a single click rather than a filter across everything.
function monthTabFor_(isoTimestamp) {
  var month = String(isoTimestamp).slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) month = new Date().toISOString().slice(0, 7);
  return month;
}

function appendRow_(tabName, row) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(tabName);
  if (!sheet) {
    sheet = ss.insertSheet(tabName);
    sheet.appendRow(HEADER);
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(8, 320); // the JSON column, kept narrow so it doesn't dominate
  }
  sheet.appendRow(row);
}

// ── Firestore REST helpers ─────────────────────────────────────────────────

function firestoreFetch_(method, url, payload) {
  if (!PROJECT_ID) throw new Error("Set the Shahzaib FIREBASE_PROJECT_ID script property before running backups.");
  var options = {
    method: method,
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  };
  if (payload !== undefined) {
    options.contentType = "application/json";
    options.payload = JSON.stringify(payload);
  }
  var response = UrlFetchApp.fetch(url, options);
  var code = response.getResponseCode();
  var text = response.getContentText();
  if (code >= 300) throw new Error("Firestore " + method + " failed (" + code + "): " + text);
  return text ? JSON.parse(text) : null;
}

// Up to 300 per run — ample for one shop. Anything beyond is picked up next run.
function queryBefore_(collectionId, fieldPath, cutoffIso) {
  var body = {
    structuredQuery: {
      from: [{ collectionId: collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath: fieldPath },
          op: "LESS_THAN_OR_EQUAL",
          value: { timestampValue: cutoffIso }
        }
      },
      limit: 300
    }
  };
  var results = firestoreFetch_("POST", BASE_URL + ":runQuery", body) || [];
  return results
    .filter(function (r) { return r.document; })
    .map(function (r) { return r.document; });
}

// Firestore's REST API wraps every value in a type tag ({stringValue: …}) --
// these convert to and from plain JSON so the sheet can hold readable data.
function valueToJs_(value) {
  if (!value) return null;
  if ("nullValue" in value) return null;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("stringValue" in value) return value.stringValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(valueToJs_);
  if ("mapValue" in value) return fieldsToJs_(value.mapValue.fields || {});
  return null;
}

function fieldsToJs_(fields) {
  var obj = {};
  Object.keys(fields).forEach(function (key) { obj[key] = valueToJs_(fields[key]); });
  return obj;
}

function jsToValue_(js) {
  if (js === null || js === undefined) return { nullValue: null };
  var t = typeof js;
  if (t === "boolean") return { booleanValue: js };
  if (t === "number") return Number.isInteger(js) ? { integerValue: String(js) } : { doubleValue: js };
  if (t === "string") {
    // ISO-8601 strings round-trip as real Timestamps, not text.
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(js)) return { timestampValue: js };
    return { stringValue: js };
  }
  if (Array.isArray(js)) return { arrayValue: { values: js.map(jsToValue_) } };
  if (t === "object") return { mapValue: { fields: jsToFields_(js) } };
  return { stringValue: String(js) };
}

function jsToFields_(obj) {
  var fields = {};
  Object.keys(obj).forEach(function (key) { fields[key] = jsToValue_(obj[key]); });
  return fields;
}

// ── One-time migration: rebuild sales totals from existing receipts ─────────
//
// The app keeps running totals in salesDaily / salesMonthly / salesYearly,
// written as each sale happens. Receipts predating that change never
// contributed, so Reports would show zero for past periods until this runs.
//
// Idempotent. Run it ONCE, before the purge starts removing receipts — after
// that they are no longer the full record and a re-run would undercount.
function backfillSalesSummaries() {
  var totals = { salesDaily: {}, salesMonthly: {}, salesYearly: {} };
  var receiptCount = 0;
  var pageToken = null;

  do {
    var url = BASE_URL + "/receipts?pageSize=300" + (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "");
    var page = firestoreFetch_("GET", url);
    (page.documents || []).forEach(function (doc) {
      var data = fieldsToJs_(doc.fields || {});
      var date = String(data.date || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
      receiptCount++;
      accumulate_(totals.salesDaily, date, data);
      accumulate_(totals.salesMonthly, date.slice(0, 7), data);
      accumulate_(totals.salesYearly, date.slice(0, 4), data);
    });
    pageToken = page.nextPageToken;
  } while (pageToken);

  var writes = [];
  Object.keys(totals).forEach(function (collectionId) {
    Object.keys(totals[collectionId]).forEach(function (period) {
      var t = totals[collectionId][period];
      writes.push({
        update: {
          name: "projects/" + PROJECT_ID + "/databases/(default)/documents/" + collectionId + "/" + period,
          fields: jsToFields_({
            period: period,
            revenue: t.revenue,
            billCount: t.billCount,
            itemCount: t.itemCount,
            discountTotal: t.discountTotal
          })
        }
      });
    });
  });

  for (var i = 0; i < writes.length; i += 400) {
    firestoreFetch_("POST", BASE_URL + ":commit", { writes: writes.slice(i, i + 400) });
  }

  SpreadsheetApp.getUi().alert(
    "Backfill complete.\n\n" + receiptCount + " receipts read.\n" + writes.length + " summary periods written."
  );
}

function accumulate_(bucket, period, data) {
  var entry = bucket[period] || (bucket[period] = { revenue: 0, billCount: 0, itemCount: 0, discountTotal: 0 });
  entry.revenue += Number(data.paid) || 0;
  entry.billCount += 1;
  entry.itemCount += (data.items || []).length;
  entry.discountTotal += Number(data.discount) || 0;
}
