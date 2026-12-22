import { buildLoanStatement, shortDate, signedMoney } from "../../utils/loanStatement.js";
import { makeTr } from "../../utils/tr.js";

const money = (value) => (Number(value) || 0).toLocaleString();
const show = (value) => (value == null || String(value).trim() === "" ? "—" : String(value));

/**
 * A customer's full loan account on one 80mm slip: who they are, every purchase
 * and payment in the order it happened with the balance after each, and what is
 * still owed at the bottom.
 *
 * Deliberately no line items — the owner asked for the total of each receipt
 * and its bill number, not a reprint of every basket. A year of trading has to
 * stay readable on a thermal roll.
 */
function LoanStatementBody({ customer, storeInfo, printerSettings, t, isRTL }) {
  const tr = makeTr(t);
  const { rows, totals, closing, reconciled } = buildLoanStatement(customer);
  const startAlign = isRTL ? "text-right" : "text-left";
  const endAlign = isRTL ? "text-left" : "text-right";
  const storeCredit = Number(customer?.borrowedBalance) || 0;

  return (
    <div
      dir={isRTL ? "rtl" : "ltr"}
      className={`text-[13px] text-black leading-snug ${isRTL ? "font-[Noto_Sans_Arabic,sans-serif]" : ""}`}
    >
      <div className="text-center mb-1">
        <p className="text-[19px] font-extrabold text-black tracking-tight">{storeInfo?.name}</p>
        {storeInfo?.address && <p className="text-[12px] font-semibold text-black">{storeInfo.address}</p>}
        {storeInfo?.phone && (
          <p className="text-[12px] font-semibold text-black">
            {tr("tel", "Tel")}: <span dir="ltr">{storeInfo.phone}</span>
          </p>
        )}
        {printerSettings?.header && (
          <p className="text-[12px] font-semibold text-black mt-1">{printerSettings.header}</p>
        )}
      </div>

      <div className="border-t-2 border-black" />
      <p className="text-center text-[14px] font-extrabold text-black py-1">
        {tr("loanStatement", "Loan Statement")}
      </p>
      <div className="border-t-2 border-black" />

      {/* Customer metadata */}
      <table className="w-full text-[12px] font-semibold leading-tight my-1">
        <tbody>
          <tr>
            <td className={startAlign}>{tr("customerName", "Customer")}</td>
            <td className={`${endAlign} font-extrabold`}>{show(customer?.name)}</td>
          </tr>
          <tr>
            <td className={startAlign}>{tr("customerId", "Customer ID")}</td>
            <td className={endAlign} dir="ltr">{show(customer?.id)}</td>
          </tr>
          <tr>
            <td className={startAlign}>{tr("phone", "Phone")}</td>
            <td className={endAlign} dir="ltr">{[customer?.phone, customer?.phone2].filter(Boolean).join(" / ") || "—"}</td>
          </tr>
          {customer?.location && (
            <tr>
              <td className={startAlign}>{tr("location", "Location")}</td>
              <td className={endAlign}>{show(customer.location)}</td>
            </tr>
          )}
          <tr>
            <td className={startAlign}>{tr("statementDate", "Statement Date")}</td>
            <td className={endAlign} dir="ltr">{new Date().toLocaleDateString("en-PK")}</td>
          </tr>
          {customer?.loanDueDate && Number(customer.remainingLoan) > 0 && (
            <tr>
              <td className={startAlign}>{tr("dueDate", "Due Date")}</td>
              <td className={endAlign} dir="ltr">{show(customer.loanDueDate)}</td>
            </tr>
          )}
        </tbody>
      </table>

      <div className="border-t-2 border-black" />
      <p className={`text-[12px] font-extrabold uppercase text-black py-1 ${startAlign}`}>
        {tr("accountHistory", "Account History")}
      </p>

      {/* `receipt-ledger` carries the thermal column widths (receiptService.js);
          without them the auto table layout pushes Balance off the paper. */}
      <table className="w-full text-[11px] text-black receipt-ledger">
        <thead>
          <tr className="font-extrabold border-b-[2.5px] border-black">
            <th className={`py-0.5 ${startAlign}`}>{tr("date", "Date")}</th>
            <th className={`py-0.5 ${startAlign}`}>{tr("particulars", "Details")}</th>
            <th className={`py-0.5 ${endAlign}`}>{tr("amount", "Amount")}</th>
            <th className={`py-0.5 ${endAlign}`}>{tr("balance", "Balance")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={4} className="py-2 text-center font-semibold">
                {tr("noLoanHistory", "No loan history yet.")}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.key} className="border-b border-black align-top">
                <td className={`py-0.5 font-bold ${startAlign}`} dir="ltr">{shortDate(row.date)}</td>
                <td className={`py-0.5 font-bold ${startAlign}`}>
                  {row.label}
                  {row.detail && <span className="block font-normal text-[10px]">{row.detail}</span>}
                </td>
                <td className={`py-0.5 font-extrabold ${endAlign}`} dir="ltr">{signedMoney(row.movement)}</td>
                <td className={`py-0.5 font-bold ${endAlign}`} dir="ltr">{money(row.balance)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      <div className="border-t-2 border-black mt-1" />
      <table className="w-full text-[12px] font-bold leading-tight my-1">
        <tbody>
          <tr>
            <td className={startAlign}>{tr("totalPurchased", "Total Purchased")}</td>
            <td className={endAlign} dir="ltr">PKR {money(totals.purchased)}</td>
          </tr>
          {totals.loanGiven > 0 && (
            <tr>
              <td className={startAlign}>{tr("loanGiven", "Loan Given")}</td>
              <td className={endAlign} dir="ltr">PKR {money(totals.loanGiven)}</td>
            </tr>
          )}
          {totals.returned > 0 && (
            <tr>
              <td className={startAlign}>{tr("returnLabel", "Return")}</td>
              <td className={endAlign} dir="ltr">− PKR {money(totals.returned)}</td>
            </tr>
          )}
          <tr>
            <td className={startAlign}>{tr("totalPaid", "Total Paid")}</td>
            <td className={endAlign} dir="ltr">− PKR {money(totals.paid)}</td>
          </tr>
        </tbody>
      </table>

      <div className="border-t-2 border-black" />
      <table className="w-full text-[15px] font-extrabold leading-tight my-1">
        <tbody>
          <tr>
            <td className={startAlign}>{tr("remainingAmount", "Remaining")}</td>
            <td className={endAlign} dir="ltr">PKR {money(closing)}</td>
          </tr>
        </tbody>
      </table>

      {storeCredit > 0 && (
        <>
          <div className="border-t border-black" />
          <table className="w-full text-[12px] font-bold leading-tight my-1">
            <tbody>
              <tr>
                <td className={startAlign}>{tr("borrowedBalance", "Store owes customer")}</td>
                <td className={endAlign} dir="ltr">PKR {money(storeCredit)}</td>
              </tr>
            </tbody>
          </table>
        </>
      )}

      {!reconciled && (
        <p className="text-[10px] font-semibold text-black pt-0.5">
          {tr(
            "statementAdjustmentNote",
            "An adjustment line reconciles older records with the current balance."
          )}
        </p>
      )}

      <div className="border-t-2 border-black mt-2 pt-1.5 text-center">
        <p className="text-[13px] font-bold text-black">
          {printerSettings?.footer || tr("thankYou", "Thank you!")}
        </p>
      </div>
    </div>
  );
}

/** The WhatsApp caption that travels with the statement image. */
function loanStatementMessage({ customer, storeInfo, t }) {
  const tr = makeTr(t);
  const { totals, closing } = buildLoanStatement(customer);
  const lines = [
    storeInfo?.name,
    `${tr("loanStatement", "Loan Statement")} — ${customer?.name || ""}`,
    `${tr("statementDate", "Statement Date")}: ${new Date().toLocaleDateString("en-PK")}`,
    ""
  ];
  if (totals.purchased > 0) lines.push(`${tr("totalPurchased", "Total Purchased")}: PKR ${money(totals.purchased)}`);
  if (totals.loanGiven > 0) lines.push(`${tr("loanGiven", "Loan Given")}: PKR ${money(totals.loanGiven)}`);
  lines.push(`${tr("totalPaid", "Total Paid")}: PKR ${money(totals.paid)}`);
  lines.push(`${tr("remainingAmount", "Remaining")}: PKR ${money(closing)}`);
  if (customer?.loanDueDate && closing > 0) lines.push(`${tr("dueDate", "Due Date")}: ${customer.loanDueDate}`);
  return lines.filter((line) => line != null).join("\n");
}

export { LoanStatementBody, loanStatementMessage };
