import { useEffect, useRef } from "react";
import {
  marcarVentaFacturada,
  obtenerPendientesArca,
  registrarFalloColaArca,
} from "../db/database";

interface UseArcaSyncOptions {
  online: boolean;
  onSynced: (ventaId: number, cae: string) => void | Promise<void>;
  onError: (error: string) => void;
  intervalMs?: number;
}

function simularEnvioArca(): Promise<{ cae: string; caeVto: string }> {
  return new Promise((resolve) => {
    setTimeout(() => {
      const cae = String(Math.floor(70000000000000 + Math.random() * 9999999999999));
      const vto = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      resolve({ cae, caeVto: vto });
    }, 600);
  });
}

export function useArcaSync({
  online,
  onSynced,
  onError,
  intervalMs = 5000,
}: UseArcaSyncOptions) {
  const procesandoRef = useRef(false);

  useEffect(() => {
    if (!online) return;

    const procesarCola = async () => {
      if (procesandoRef.current) return;
      procesandoRef.current = true;

      try {
        const pendientes = await obtenerPendientesArca(5);
        for (const item of pendientes) {
          let cae: string;
          try {
            const respuesta = await simularEnvioArca();
            cae = respuesta.cae;
            await marcarVentaFacturada(
              item.cola_id,
              item.venta_id,
              respuesta.cae,
              respuesta.caeVto
            );
          } catch (err) {
            await registrarFalloColaArca(item.cola_id, String(err));
            onError(`Falló el envío de prueba para la venta #${item.venta_id}: ${err}`);
            continue;
          }

          try {
            await onSynced(item.venta_id, cae);
          } catch (err) {
            onError(
              `La venta #${item.venta_id} se actualizó, pero no se pudo refrescar la pantalla: ${err}`
            );
          }
        }
      } catch (err) {
        onError(`No se pudo procesar la cola local: ${err}`);
      } finally {
        procesandoRef.current = false;
      }
    };

    void procesarCola();
    const id = window.setInterval(procesarCola, intervalMs);
    return () => window.clearInterval(id);
  }, [online, onSynced, onError, intervalMs]);
}