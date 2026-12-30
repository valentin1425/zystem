import { useEffect, useState } from "react";
import {
  actualizarStockYPrecio,
  crearProducto,
  eliminarProducto,
  Producto,
} from "../db/database";

interface Theme {
  bg: string;
  card: string;
  border: string;
  text: string;
  muted: string;
  inputBg: string;
  btnBg: string;
  btnText: string;
  accent: string;
}

interface StockViewProps {
  productos: Producto[];
  theme: Theme;
  codigoEscaneado: string | null;
  onCodigoProcesado: () => void;
  onRecargar: () => Promise<void>;
  onMensaje: (msg: string) => void;
}

export function StockView({
  productos,
  theme,
  codigoEscaneado,
  onCodigoProcesado,
  onRecargar,
  onMensaje,
}: StockViewProps) {
  const [busqueda, setBusqueda] = useState("");
  const [editandoId, setEditandoId] = useState<number | null>(null);
  const [editStock, setEditStock] = useState("");
  const [editPrecio, setEditPrecio] = useState("");
  const [productoAEliminar, setProductoAEliminar] = useState<Producto | null>(null);

  // Formulario de alta rápida
  const [nuevoCodigo, setNuevoCodigo] = useState("");
  const [nuevoNombre, setNuevoNombre] = useState("");
  const [nuevoPrecio, setNuevoPrecio] = useState("");
  const [nuevoStock, setNuevoStock] = useState("0");
  const [esPesable, setEsPesable] = useState(false);

  // Cuando llega un escaneo desde App.tsx estando en la pestaña Stock
  useEffect(() => {
    if (!codigoEscaneado) return;

    const existente = productos.find(
      (p) => p.codigo_barras === codigoEscaneado
    );

    if (existente) {
      setBusqueda(codigoEscaneado);
      setEditandoId(existente.id);
      setEditStock(String(existente.stock));
      setEditPrecio(String(existente.precio_venta));
      onMensaje(`Editando: ${existente.nombre}`);
    } else {
      setEditandoId(null);
      setNuevoCodigo(codigoEscaneado);
      onMensaje(`Código nuevo (${codigoEscaneado}): completá los datos para crearlo.`);
    }

    onCodigoProcesado();
  }, [codigoEscaneado, productos, onCodigoProcesado, onMensaje]);

  const productosFiltrados = productos.filter((p) => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return true;
    return (
      p.nombre.toLowerCase().includes(q) ||
      (p.codigo_barras ?? "").toLowerCase().includes(q)
    );
  });

  const handleCrear = async (e: React.FormEvent) => {
    e.preventDefault();
    const precio = Number(nuevoPrecio);
    const stock = Number(nuevoStock);

    if (
      !nuevoNombre.trim() ||
      !nuevoPrecio.trim() ||
      !Number.isFinite(precio) ||
      precio < 0
    ) {
      onMensaje("Completá al menos nombre y precio válido.");
      return;
    }

    try {
      await crearProducto({
        codigo_barras: nuevoCodigo.trim() ? nuevoCodigo.trim() : null,
        nombre: nuevoNombre.trim(),
        precio_venta: precio,
        stock: Number.isNaN(stock) ? 0 : stock,
        es_pesable: esPesable ? 1 : 0,
        iva_alicuota: 21,
      });

      setNuevoCodigo("");
      setNuevoNombre("");
      setNuevoPrecio("");
      setNuevoStock("0");
      setEsPesable(false);
      await onRecargar();
      onMensaje(`Producto "${nuevoNombre.trim()}" creado.`);
    } catch (err) {
      onMensaje(`Error al crear producto: ${err}`);
    }
  };

  const iniciarEdicion = (p: Producto) => {
    setEditandoId(p.id);
    setEditStock(String(p.stock));
    setEditPrecio(String(p.precio_venta));
  };

  const guardarEdicion = async (id: number, nombre: string) => {
    const stock = Number(editStock);
    const precio = Number(editPrecio);
    if (
      !editStock.trim() ||
      !editPrecio.trim() ||
      !Number.isFinite(stock) ||
      !Number.isFinite(precio) ||
      precio < 0
    ) {
      onMensaje("Stock o precio inválido.");
      return;
    }

    try {
      await actualizarStockYPrecio(id, stock, precio);
      setEditandoId(null);
      await onRecargar();
      onMensaje(`Actualizado: ${nombre} (Stock: ${stock}, $${precio})`);
    } catch (err) {
      onMensaje(`Error al actualizar: ${err}`);
    }
  };

  const confirmarEliminar = async () => {
    if (!productoAEliminar) return;
    try {
      await eliminarProducto(productoAEliminar.id);
      if (editandoId === productoAEliminar.id) setEditandoId(null);
      await onRecargar();
      onMensaje(`Producto "${productoAEliminar.nombre}" quitado del inventario.`);
      setProductoAEliminar(null);
    } catch (err) {
      onMensaje(`Error al quitar producto: ${err}`);
    }
  };

  const inputStyle: React.CSSProperties = {
    padding: 8,
    fontSize: 14,
    borderRadius: 6,
    border: `1px solid ${theme.border}`,
    background: theme.inputBg,
    color: theme.text,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* Alta rápida */}
      <form
        onSubmit={handleCrear}
        style={{
          background: theme.card,
          border: `1px solid ${theme.border}`,
          borderRadius: 8,
          padding: 16,
        }}
      >
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Agregar producto</h2>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1.2fr 2fr 1fr 0.8fr auto auto",
            gap: 8,
            alignItems: "center",
          }}
        >
          <input
            type="text"
            placeholder="Código de barras"
            value={nuevoCodigo}
            onChange={(e) => setNuevoCodigo(e.target.value)}
            style={inputStyle}
          />
          <input
            type="text"
            placeholder="Nombre del producto"
            value={nuevoNombre}
            onChange={(e) => setNuevoNombre(e.target.value)}
            style={inputStyle}
          />
          <input
            type="number"
            step="0.01"
            placeholder="Precio"
            value={nuevoPrecio}
            onChange={(e) => setNuevoPrecio(e.target.value)}
            style={inputStyle}
          />
          <input
            type="number"
            step="0.001"
            placeholder="Stock"
            value={nuevoStock}
            onChange={(e) => setNuevoStock(e.target.value)}
            style={inputStyle}
          />
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              fontSize: 13,
              color: theme.muted,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={esPesable}
              onChange={(e) => setEsPesable(e.target.checked)}
            />
            Pesable
          </label>
          <button
            type="submit"
            style={{
              padding: "8px 16px",
              borderRadius: 6,
              border: "none",
              background: theme.accent,
              color: "#fff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Guardar
          </button>
        </div>
      </form>

      {/* Buscador + Tabla */}
      <div
        style={{
          background: theme.card,
          border: `1px solid ${theme.border}`,
          borderRadius: 8,
          padding: 16,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            marginBottom: 12,
          }}
        >
          <h2 style={{ margin: 0, fontSize: 18 }}>
            Inventario ({productosFiltrados.length})
          </h2>
          <input
            type="text"
            placeholder="Buscar por nombre o código (o escaneá directo)..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            style={{ ...inputStyle, width: 320 }}
          />
        </div>

        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr style={{ borderBottom: `2px solid ${theme.border}`, textAlign: "left" }}>
              <th style={{ paddingBottom: 8 }}>Código</th>
              <th>Producto</th>
              <th>Precio</th>
              <th>Stock</th>
              <th>Tipo</th>
              <th style={{ textAlign: "right" }}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {productosFiltrados.map((p) => {
              const editando = editandoId === p.id;
              return (
                <tr key={p.id} style={{ borderBottom: `1px solid ${theme.border}` }}>
                  <td style={{ padding: "8px 0", color: theme.muted }}>
                    {p.codigo_barras ?? "-"}
                  </td>
                  <td style={{ fontWeight: 500 }}>{p.nombre}</td>
                  <td>
                    {editando ? (
                      <input
                        type="number"
                        step="0.01"
                        value={editPrecio}
                        onChange={(e) => setEditPrecio(e.target.value)}
                        style={{ ...inputStyle, width: 90, padding: 4 }}
                      />
                    ) : (
                      `$${p.precio_venta.toLocaleString("es-AR")}`
                    )}
                  </td>
                  <td>
                    {editando ? (
                      <input
                        type="number"
                        step="0.001"
                        value={editStock}
                        onChange={(e) => setEditStock(e.target.value)}
                        style={{ ...inputStyle, width: 80, padding: 4 }}
                      />
                    ) : (
                      p.stock
                    )}
                  </td>
                  <td style={{ color: theme.muted }}>
                    {p.es_pesable ? "Pesable" : "Unidad"}
                  </td>
                  <td style={{ textAlign: "right" }}>
                    {editando ? (
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <button
                          onClick={() => guardarEdicion(p.id, p.nombre)}
                          style={{
                            padding: "4px 10px",
                            borderRadius: 6,
                            border: "none",
                            background: theme.accent,
                            color: "#fff",
                            cursor: "pointer",
                          }}
                        >
                          Guardar
                        </button>
                        <button
                          onClick={() => setEditandoId(null)}
                          style={{
                            padding: "4px 10px",
                            borderRadius: 6,
                            border: `1px solid ${theme.border}`,
                            background: "transparent",
                            color: theme.muted,
                            cursor: "pointer",
                          }}
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => iniciarEdicion(p)}
                        style={{
                          padding: "4px 10px",
                          borderRadius: 6,
                          border: `1px solid ${theme.border}`,
                          background: theme.btnBg,
                          color: theme.btnText,
                          cursor: "pointer",
                        }}
                      >
                        Editar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setProductoAEliminar(p)}
                      style={{
                        marginLeft: 6,
                        padding: "4px 10px",
                        borderRadius: 6,
                        border: `1px solid ${theme.border}`,
                        background: "transparent",
                        color: theme.muted,
                        cursor: "pointer",
                      }}
                    >
                      Eliminar
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {productoAEliminar && (
        <div
          role="presentation"
          onClick={() => setProductoAEliminar(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            background: "rgba(0, 0, 0, 0.55)",
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="stock-delete-title"
            onClick={(event) => event.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 420,
              padding: 24,
              borderRadius: 10,
              border: `1px solid ${theme.border}`,
              background: theme.card,
              color: theme.text,
              boxShadow: "0 20px 40px rgba(0,0,0,0.35)",
            }}
          >
            <h2 id="stock-delete-title" style={{ marginTop: 0 }}>
              zsystem
            </h2>
            <p>
              ¿Quitar <strong>{productoAEliminar.nombre}</strong> del inventario?
            </p>
            <p style={{ color: theme.muted, fontSize: 13 }}>
              El historial de ventas se conservará.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
              <button
                type="button"
                onClick={() => setProductoAEliminar(null)}
                style={{
                  padding: "9px 14px",
                  borderRadius: 6,
                  border: `1px solid ${theme.border}`,
                  background: "transparent",
                  color: theme.text,
                  cursor: "pointer",
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void confirmarEliminar()}
                style={{
                  padding: "9px 14px",
                  borderRadius: 6,
                  border: "none",
                  background: theme.accent,
                  color: "#fff",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Quitar producto
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}