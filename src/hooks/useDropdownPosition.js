import { useState, useEffect, useRef } from "react";

export function useDropdownPosition() {
  const triggerRef = useRef(null);
  const dropdownRef = useRef(null);
  const [position, setPosition] = useState({ openUp: false });
  const [measured, setMeasured] = useState(false);

  useEffect(() => {
    if (!triggerRef.current || !dropdownRef.current) return;

    const calculatePosition = () => {
      const trigger = triggerRef.current.getBoundingClientRect();
      const dropdown = dropdownRef.current.getBoundingClientRect();

      const viewport = {
        height: window.innerHeight,
      };

      // Calculate vertical position - determine if we should open upward
      const spaceBelow = viewport.height - trigger.bottom;
      const spaceAbove = trigger.top;
      const dropdownHeight = dropdown.height || 240;
      const gapSize = 8;

      let openUp = false;
      if (spaceBelow < dropdownHeight + gapSize && spaceAbove > dropdownHeight + gapSize) {
        openUp = true;
      }

      setPosition({ openUp });
      setMeasured(true);
    };

    // Wait a frame for dropdown to render and measure
    const timer = requestAnimationFrame(() => {
      calculatePosition();
    });

    // Recalculate on window resize and scroll
    window.addEventListener("resize", calculatePosition);
    window.addEventListener("scroll", calculatePosition);

    return () => {
      cancelAnimationFrame(timer);
      window.removeEventListener("resize", calculatePosition);
      window.removeEventListener("scroll", calculatePosition);
    };
  }, []);

  return { triggerRef, dropdownRef, position, measured };
}
