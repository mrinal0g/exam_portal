import { useEffect, useRef, useState } from "react";

export default function ExamTimer({ endsAt, onExpire }) {
  const [now, setNow] = useState(Date.now());
  const expired = useRef(false);
  const expireRef = useRef(onExpire);
  expireRef.current = onExpire;

  useEffect(() => {
    expired.current = false;
    const interval = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(interval);
  }, [endsAt]);

  const seconds = Math.max(0, Math.ceil((new Date(endsAt).getTime() - now) / 1000));
  useEffect(() => {
    if (seconds === 0 && !expired.current) {
      expired.current = true;
      expireRef.current();
    }
  }, [seconds]);

  return <strong className="exam-timer" aria-live="off">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</strong>;
}
