import { useEffect, useMemo, useState } from "react";
import { buildLoanReminders, reminderDayKey, shopDateKey } from "../utils/loanReminders.js";

export function useLoanReminders(customers) {
  const [today, setToday] = useState(shopDateKey);
  const [reminderDay, setReminderDay] = useState(reminderDayKey);
  useEffect(() => {
    const refresh = () => {
      setToday(shopDateKey());
      setReminderDay(reminderDayKey());
    };
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const reminders = useMemo(() => buildLoanReminders(customers, today), [customers, today]);
  return { reminders, today, reminderDay };
}
