import { useEffect, useRef } from "react";

interface UseBarcodeScannerOptions {
  onScan: (codigo: string) => void;
  minLength?: number;
  maxDelayMs?: number;
}

export function useBarcodeScanner({
  onScan,
  minLength = 4,
  maxDelayMs = 45,
}: UseBarcodeScannerOptions) {
  const bufferRef = useRef<string>("");
  const lastTimeRef = useRef<number>(0);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement && e.target.type === "number") {
        bufferRef.current = "";
        lastTimeRef.current = Date.now();
        return;
      }

      const now = Date.now();
      const diff = now - lastTimeRef.current;

      // Si pasó mucho tiempo entre teclas, reiniciamos el buffer (fue escritura humana)
      if (diff > maxDelayMs) {
        bufferRef.current = "";
      }
      lastTimeRef.current = now;

      if (e.key === "Enter") {
        if (bufferRef.current.length >= minLength) {
          e.preventDefault();
          onScan(bufferRef.current);
        }
        bufferRef.current = "";
        return;
      }

      if (e.key === "+" || e.key === "-") return;

      if (e.key.length === 1) {
        bufferRef.current += e.key;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onScan, minLength, maxDelayMs]);
}