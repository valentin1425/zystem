import { useCallback, useEffect, useRef, useState } from "react";
import { StockView } from "./components/Stockview";
import "./ticket.css";
import { useArcaSync } from "./hooks/useArcaSync";
import {
  buscarPorCodigo,
  crearRespaldoBaseDatos,
  getDb,
  listarColaArca,
  listarProductos,
  listarVentasDelDia,
  Producto,
  registrarVenta,
  VentaPendienteArca,
} from "./db/database";
import { useBarcodeScanner } from "./hooks/useBarcodeScanner";


interface ItemCarrito {
  producto: Producto;
  cantidad: number;
}

interface TicketImpresion {
  ventaId: number;
  fecha: string;
  metodoPago: string;
  items: Array<{
    nombre: string;
    cantidad: number;
    precioUnitario: number;
    subtotal: number;
  }>;
  total: number;
}

interface ConfirmacionStock {
  producto: Producto;
  cantidadSolicitada: number;
  stockDisponible: number;
}

const METODOS_PAGO = [
  { id: "EFECTIVO", label: "Efectivo", key: "1" },
  { id: "DEBITO", label: "Débito", key: "2" },
  { id: "CREDITO", label: "Crédito", key: "3" },
  { id: "QR", label: "QR", key: "4" },
  { id: "TRANSFERENCIA", label: "Transferencia", key: "5" },
];

const VENTAS_POR_PAGINA = 10;

const TIPOS_TICKET = [
  { id: "normal", label: "Normal", disponible: true },
  { id: "fiscal", label: "Fiscal", disponible: false },
  { id: "ambos", label: "Ambos", disponible: false },
] as const;

type TipoTicket = (typeof TIPOS_TICKET)[number]["id"];

function stockMaximoDisponible(producto: Producto): number {
  const stock = Number.isFinite(producto.stock) ? Math.max(0, producto.stock) : 0;
  return producto.es_pesable
    ? Math.floor(stock * 1000) / 1000
    : Math.floor(stock);
}

function App() {
  const [productos, setProductos] = useState<Producto[]>([]);
  const [colaArca, setColaArca] = useState<VentaPendienteArca[]>([]);
  const [carrito, setCarrito] = useState<ItemCarrito[]>([]);
  const [gramosEditados, setGramosEditados] = useState<Record<number, string>>({});
  const [stockNegativoPermitido, setStockNegativoPermitido] = useState<number[]>([]);
  const [confirmacionStock, setConfirmacionStock] = useState<ConfirmacionStock | null>(null);
  const [productoSeleccionadoId, setProductoSeleccionadoId] = useState<number | null>(null);
  const [ticketImpresion, setTicketImpresion] = useState<TicketImpresion | null>(null);
  const [paginaVentas, setPaginaVentas] = useState(0);
  const [hayMasVentas, setHayMasVentas] = useState(false);
  const [cargandoMasVentas, setCargandoMasVentas] = useState(false);
  const [codigoManual, setCodigoManual] = useState("");
  const [mensaje, setMensaje] = useState("Iniciando base de datos...");
  const [mensajeVisible, setMensajeVisible] = useState(false);
  const [vista, setVista] = useState<"caja" | "stock" | "cierre">("caja");
  const [codigoParaStock, setCodigoParaStock] = useState<string | null>(null);

  // Dark mode (guardado en localStorage)
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem("pos-dark-mode") !== "false";
  });

  const [navigatorOnline, setNavigatorOnline] = useState(navigator.onLine);
  const estaOnline = navigatorOnline;

useEffect(() => {
  const onOnline = () => setNavigatorOnline(true);
  const onOffline = () => setNavigatorOnline(false);
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  return () => {
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
  };
}, []);



  // Estado del modal de cobro
  const [modalCobroAbierto, setModalCobroAbierto] = useState(false);
  const [procesandoCobro, setProcesandoCobro] = useState(false);
  const [metodoPago, setMetodoPago] = useState("EFECTIVO");
  const [tipoTicket, setTipoTicket] = useState<TipoTicket>("normal");
  const primerBotonRef = useRef<HTMLButtonElement | null>(null);
  const impresionSolicitadaRef = useRef(false);
  const cargandoMasVentasRef = useRef(false);
  const procesandoCobroRef = useRef(false);

  useEffect(() => {
    localStorage.setItem("pos-dark-mode", String(darkMode));
    document.body.style.background = darkMode ? "#20272d" : "#f5f3ee";
    document.body.style.color = darkMode ? "#f3f1eb" : "#252a30";
  }, [darkMode]);

  useEffect(() => {
    if (!mensaje || mensaje.startsWith("Iniciando")) return;

    setMensajeVisible(true);
    const timeoutId = window.setTimeout(() => setMensajeVisible(false), 4000);
    return () => window.clearTimeout(timeoutId);
  }, [mensaje]);

  // Paleta de colores según tema
  const theme = darkMode
    ? {
        bg: "#20272d",
        card: "#2b343b",
        border: "#414c54",
        text: "#f3f1eb",
        muted: "#b1b8bb",
        inputBg: "#20272d",
        statusBg: "#2b343b",
        btnBg: "#39444c",
        btnText: "#f3f1eb",
        accent: "#245b70",
        checkout: "#a84f2c",
        overlay: "rgba(16, 22, 27, 0.78)",
      }
    : {
        bg: "#f5f3ee",
        card: "#ffffff",
        border: "#d9d5cc",
        text: "#252a30",
        muted: "#656b70",
        inputBg: "#ffffff",
        statusBg: "#eae7df",
        btnBg: "#eae7df",
        btnText: "#252a30",
        accent: "#245b70",
        checkout: "#a84f2c",
        overlay: "rgba(37, 42, 48, 0.55)",
      };


  const recargarDatos = useCallback(async () => {
    const [listaProductos, listaCola] = await Promise.all([
      listarProductos(),
      listarColaArca(VENTAS_POR_PAGINA + 1, 0),
    ]);
    setProductos(listaProductos);
    setColaArca(listaCola.slice(0, VENTAS_POR_PAGINA));
    setPaginaVentas(0);
    setHayMasVentas(listaCola.length > VENTAS_POR_PAGINA);
  }, []);

  const cargarMasVentas = useCallback(async () => {
    if (!hayMasVentas || cargandoMasVentasRef.current) return;

    const siguientePagina = paginaVentas + 1;
    cargandoMasVentasRef.current = true;
    setCargandoMasVentas(true);
    try {
      const ventasAnteriores = await listarColaArca(
        VENTAS_POR_PAGINA + 1,
        siguientePagina * VENTAS_POR_PAGINA
      );
      setColaArca((actuales) => {
        const idsActuales = new Set(actuales.map((venta) => venta.id));
        const nuevasVentas = ventasAnteriores
          .slice(0, VENTAS_POR_PAGINA)
          .filter((venta) => !idsActuales.has(venta.id));
        return [...actuales, ...nuevasVentas];
      });
      setPaginaVentas(siguientePagina);
      setHayMasVentas(ventasAnteriores.length > VENTAS_POR_PAGINA);
    } catch (err) {
      setMensaje(`Error al cargar ventas anteriores: ${err}`);
    } finally {
      cargandoMasVentasRef.current = false;
      setCargandoMasVentas(false);
    }
  }, [hayMasVentas, paginaVentas]);

  useEffect(() => {
    getDb()
      .then(() => recargarDatos())
      .then(() => setMensaje("Listo para escanear o elegir productos."))
      .catch((err) => setMensaje(`Error SQLite: ${err}`));
  }, [recargarDatos]);


  useArcaSync({
  online: estaOnline,
  onSynced: useCallback(
    async (ventaId: number, cae: string) => {
      await recargarDatos();
      setMensaje(
        `Simulación ARCA: venta #${ventaId}, CAE de prueba ${cae}. No es una autorización fiscal real.`
      );
    },
    [recargarDatos]
  ),
  onError: useCallback((error: string) => {
    setMensaje(`Error en sincronización de prueba: ${error}`);
  }, []),
});

  // Enfocar automáticamente el primer método de pago al abrir el modal
  useEffect(() => {
    if (modalCobroAbierto) {
      primerBotonRef.current?.focus();
    }
  }, [modalCobroAbierto]);

  useEffect(() => {
    const limpiarTicket = () => setTicketImpresion(null);
    window.addEventListener("afterprint", limpiarTicket);
    return () => window.removeEventListener("afterprint", limpiarTicket);
  }, []);

  useEffect(() => {
    if (!ticketImpresion) {
      impresionSolicitadaRef.current = false;
      return;
    }
    if (impresionSolicitadaRef.current) return;

    impresionSolicitadaRef.current = true;
    window.print();
  }, [ticketImpresion]);

  const agregarAlCarrito = useCallback((producto: Producto, cantidad = 1) => {
    const existente = carrito.find((item) => item.producto.id === producto.id);
    const cantidadActual = existente?.cantidad ?? 0;
    const maximo = stockMaximoDisponible(producto);
    const cantidadPropuesta = Number((cantidadActual + cantidad).toFixed(3));
    const excedeStock = cantidadPropuesta > maximo + 0.000000001;
    const permitido = stockNegativoPermitido.includes(producto.id);

    if (excedeStock && !permitido) {
      setConfirmacionStock({
        producto,
        cantidadSolicitada: cantidadPropuesta,
        stockDisponible: maximo,
      });
      return;
    }

    if (cantidadPropuesta <= cantidadActual) {
      setMensaje(`No hay más stock disponible de ${producto.nombre}.`);
      return;
    }

    setProductoSeleccionadoId(producto.id);
    setCarrito((prev) => {
      if (prev.some((item) => item.producto.id === producto.id)) {
        return prev.map((i) =>
          i.producto.id === producto.id
            ? { ...i, cantidad: cantidadPropuesta }
            : i
        );
      }
      return [...prev, { producto, cantidad: cantidadPropuesta }];
    });
    setMensaje(
      excedeStock
        ? `Se permitió exceder el stock de ${producto.nombre}; quedará negativo al confirmar la venta.`
        : `Agregado: ${producto.nombre}`
    );
  }, [carrito, stockNegativoPermitido]);

  const cambiarCantidad = useCallback((productoId: number, cambio: number) => {
    const item = carrito.find((actual) => actual.producto.id === productoId);
    if (!item) return;

    const maximo = stockMaximoDisponible(item.producto);
    const cantidadPropuesta = Number((item.cantidad + cambio).toFixed(3));
    const excedeStock = cantidadPropuesta > maximo + 0.000000001;
    const permitido = stockNegativoPermitido.includes(productoId);

    if (cambio > 0 && excedeStock && !permitido) {
      setConfirmacionStock({
        producto: item.producto,
        cantidadSolicitada: cantidadPropuesta,
        stockDisponible: maximo,
      });
      return;
    }

    const cantidadFinal = Math.max(
      item.producto.es_pesable ? 0.001 : 1,
      cantidadPropuesta
    );

    if (cantidadFinal === item.cantidad) {
      return;
    }

    setProductoSeleccionadoId(productoId);
    setCarrito((prev) =>
      prev.map((item) =>
        item.producto.id === productoId
          ? {
              ...item,
              cantidad: cantidadFinal,
            }
          : item
      )
    );
    setStockNegativoPermitido((actuales) =>
      cantidadFinal > maximo
          ? actuales
          : actuales.filter((id) => id !== productoId)
    );
    if (item.producto.es_pesable) {
      setGramosEditados((actuales) => ({
          ...actuales,
          [productoId]: String(Math.round(cantidadFinal * 1000)),
      }));
    }
    if (excedeStock) {
      setMensaje(
        `Se permitió exceder el stock de ${item.producto.nombre}; quedará negativo al confirmar la venta.`
      );
    }
  }, [carrito, stockNegativoPermitido]);

  const establecerCantidadPesable = useCallback((productoId: number, gramos: number) => {
    const item = carrito.find((actual) => actual.producto.id === productoId);
    if (!item || !Number.isFinite(gramos) || gramos <= 0) return;

    const cantidadKg = Number((gramos / 1000).toFixed(3));
    const maximo = stockMaximoDisponible(item.producto);
    const excedeStock = cantidadKg > maximo + 0.000000001;
    const permitido = stockNegativoPermitido.includes(productoId);

    if (excedeStock && !permitido) {
      setConfirmacionStock({
        producto: item.producto,
        cantidadSolicitada: cantidadKg,
        stockDisponible: maximo,
      });
      return;
    }

    setProductoSeleccionadoId(productoId);
    setCarrito((actuales) =>
      actuales.map((actual) =>
        actual.producto.id === productoId
          ? { ...actual, cantidad: cantidadKg }
          : actual
      )
    );
    setStockNegativoPermitido((actuales) =>
      excedeStock
        ? actuales
        : actuales.filter((id) => id !== productoId)
    );
    setGramosEditados((actuales) => ({
      ...actuales,
      [productoId]: String(gramos),
    }));
    if (excedeStock) {
      setMensaje(
        `Se permitió exceder el stock de ${item.producto.nombre}; quedará negativo al confirmar la venta.`
      );
    }
  }, [carrito, stockNegativoPermitido]);

  const quitarDelCarrito = useCallback((productoId: number) => {
    setCarrito((prev) => prev.filter((item) => item.producto.id !== productoId));
    setProductoSeleccionadoId((actual) => actual === productoId ? null : actual);
    setStockNegativoPermitido((actuales) =>
      actuales.filter((id) => id !== productoId)
    );
    setGramosEditados((actuales) => {
      const restantes = { ...actuales };
      delete restantes[productoId];
      return restantes;
    });
    setMensaje("Producto quitado del carrito.");
  }, []);

  const confirmarStockNegativo = useCallback(() => {
    if (!confirmacionStock) return;

    const { producto, cantidadSolicitada } = confirmacionStock;
    setStockNegativoPermitido((actuales) =>
      actuales.includes(producto.id) ? actuales : [...actuales, producto.id]
    );
    setGramosEditados((actuales) => ({
      ...actuales,
      [producto.id]: String(Math.round(cantidadSolicitada * 1000)),
    }));
    setProductoSeleccionadoId(producto.id);
    setCarrito((prev) => {
      if (prev.some((item) => item.producto.id === producto.id)) {
        return prev.map((item) =>
          item.producto.id === producto.id
            ? { ...item, cantidad: cantidadSolicitada }
            : item
        );
      }
      return [...prev, { producto, cantidad: cantidadSolicitada }];
    });
    setConfirmacionStock(null);
    setMensaje(
      `Se permitió exceder el stock de ${producto.nombre}; quedará negativo al confirmar la venta.`
    );
  }, [confirmacionStock]);

  const cancelarStockNegativo = useCallback(() => {
    if (confirmacionStock) {
      setGramosEditados((actuales) => {
        const restantes = { ...actuales };
        delete restantes[confirmacionStock.producto.id];
        return restantes;
      });
    }
    setConfirmacionStock(null);
    setMensaje("Cantidad sin cambios; la venta se detuvo por falta de stock.");
  }, [confirmacionStock]);

  const limpiarCarrito = useCallback(() => {
    if (carrito.length === 0) return;
    setCarrito([]);
    setProductoSeleccionadoId(null);
    setStockNegativoPermitido([]);
    setGramosEditados({});
    setMensaje("Carrito vaciado.");
  }, [carrito.length]);

  const procesarCodigo = useCallback(
  async (codigo: string) => {
    if (modalCobroAbierto || confirmacionStock) return;

    if (vista !== "caja") {
      if (vista === "stock") setCodigoParaStock(codigo);
      return;
    }

    setCodigoManual("");
    const prod = await buscarPorCodigo(codigo);
    if (!prod) {
      setMensaje(`No se encontró el código: ${codigo}`);
      return;
    }
    agregarAlCarrito(prod, 1);
  },
  [agregarAlCarrito, confirmacionStock, modalCobroAbierto, vista]
);

  useBarcodeScanner({ onScan: procesarCodigo });

  useEffect(() => {
    const manejarAtajoCantidad = (e: KeyboardEvent) => {
      if (
        vista !== "caja" ||
        modalCobroAbierto ||
        confirmacionStock ||
        carrito.length === 0
      ) return;
      const target = e.target;
      if (
        target instanceof HTMLInputElement &&
        target.value.trim() !== ""
      ) {
        return;
      }
      if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
        return;
      }

      if (e.key !== "+" && e.key !== "-") return;
      e.preventDefault();

      const productoActivo =
        carrito.find((item) => item.producto.id === productoSeleccionadoId) ??
        carrito[carrito.length - 1];
      const paso = productoActivo.producto.es_pesable ? 0.1 : 1;
      if (e.key === "-" && productoActivo.cantidad <= paso) return;

      cambiarCantidad(
        productoActivo.producto.id,
        e.key === "+" ? paso : -paso
      );
    };

    window.addEventListener("keydown", manejarAtajoCantidad);
    return () => window.removeEventListener("keydown", manejarAtajoCantidad);
  }, [
    carrito,
    cambiarCantidad,
    confirmacionStock,
    modalCobroAbierto,
    productoSeleccionadoId,
    vista,
  ]);

  const abrirModalCobro = useCallback(() => {
    if (carrito.length === 0) {
      setMensaje("El carrito está vacío.");
      return;
    }
    setMetodoPago("EFECTIVO");
    setTipoTicket("normal");
    setModalCobroAbierto(true);
  }, [carrito.length]);

  const confirmarCobro = useCallback(
    async (metodoElegido: string) => {
      if (carrito.length === 0 || procesandoCobroRef.current) return;
      procesandoCobroRef.current = true;
      setProcesandoCobro(true);
      try {
        const itemsTicket = carrito.map(({ producto, cantidad }) => ({
          nombre: producto.nombre,
          cantidad,
          precioUnitario: producto.precio_venta,
          subtotal: Number((producto.precio_venta * cantidad).toFixed(2)),
        }));
        const totalVenta = Number(
          itemsTicket.reduce((total, item) => total + item.subtotal, 0).toFixed(2)
        );
        const ventaId = await registrarVenta(
          carrito,
          metodoElegido,
          stockNegativoPermitido
        );
        setCarrito([]);
        setProductoSeleccionadoId(null);
        setStockNegativoPermitido([]);
        setGramosEditados({});
        setModalCobroAbierto(false);
        setTicketImpresion({
          ventaId,
          fecha: new Date().toLocaleString("es-AR"),
          metodoPago: metodoElegido,
          items: itemsTicket,
          total: totalVenta,
        });
        setMensaje(
          stockNegativoPermitido.length > 0
            ? `Venta #${ventaId} registrada; el stock de los productos autorizados quedó negativo.`
            : `Venta #${ventaId} registrada. Abriendo impresión del ticket no fiscal.`
        );
        try {
          await recargarDatos();
        } catch (err) {
          setMensaje(
            `Venta #${ventaId} registrada; error al actualizar la pantalla: ${err}. El ticket no fiscal está listo para imprimir.`
          );
        }
      } catch (err) {
        setMensaje(`Error al registrar venta: ${err}`);
      } finally {
        procesandoCobroRef.current = false;
        setProcesandoCobro(false);
      }
    },
    [carrito, recargarDatos, stockNegativoPermitido]
  );

  // Atajos globales: F3 limpia, F5 cobra, y con el modal abierto: 1-5 elige, Esc cierra, Enter confirma
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmacionStock && e.key === "Escape") {
        e.preventDefault();
        cancelarStockNegativo();
        return;
      }

      if (confirmacionStock) return;

      if (e.key === "F3") {
        e.preventDefault();
        if (!modalCobroAbierto) limpiarCarrito();
        return;
      }

      if (e.key === "F5") {
        e.preventDefault();
        if (!modalCobroAbierto) abrirModalCobro();
        return;
      }

      

      if (!modalCobroAbierto) return;

      if (e.key === "Escape") {
        e.preventDefault();
        if (!procesandoCobroRef.current) setModalCobroAbierto(false);
        return;
      }

      const atajo = METODOS_PAGO.find((m) => m.key === e.key);
      if (atajo) {
        e.preventDefault();
        setMetodoPago(atajo.id);
        return;
      }

      if (e.key === "Enter") {
        // Si el foco está en un botón de método, igual confirma la venta con el método actual
        e.preventDefault();
        confirmarCobro(metodoPago);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    modalCobroAbierto,
    confirmacionStock,
    cancelarStockNegativo,
    abrirModalCobro,
    limpiarCarrito,
    confirmarCobro,
    metodoPago,
  ]);

  const total = carrito.reduce(
    (acc, item) => acc + item.producto.precio_venta * item.cantidad,
    0
  );
  const productoActivoId =
    productoSeleccionadoId ?? carrito[carrito.length - 1]?.producto.id ?? null;

  const handleBuscarManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const consulta = codigoManual.trim();
    if (!consulta) return;

    const codigoExacto = productos.find(
      (producto) => producto.codigo_barras === consulta
    );
    if (codigoExacto) {
      agregarAlCarrito(codigoExacto, 1);
      setCodigoManual("");
      return;
    }

    const productoElegido = productosCajaFiltrados[0];
    if (productoElegido) {
      agregarAlCarrito(productoElegido, productoElegido.es_pesable ? 0.1 : 1);
      setCodigoManual("");
      return;
    }

    await procesarCodigo(consulta);
    setCodigoManual("");
  };

  const productosCajaFiltrados = productos
    .filter((producto) => {
      const consulta = codigoManual.trim().toLocaleLowerCase("es");
      if (!consulta) return false;
      return (
        producto.nombre.toLocaleLowerCase("es").includes(consulta) ||
        (producto.codigo_barras ?? "").toLocaleLowerCase("es").includes(consulta)
      );
    })
    .slice(0, 8);

  const exportarVentasDelDia = async () => {
    const ahora = new Date();
    const fechaLocal = [
      ahora.getFullYear(),
      String(ahora.getMonth() + 1).padStart(2, "0"),
      String(ahora.getDate()).padStart(2, "0"),
    ].join("-");

    try {
      const ventas = await listarVentasDelDia(fechaLocal);
      if (ventas.length === 0) {
        setMensaje("No hay ventas para exportar hoy.");
        return;
      }
      const { jsPDF } = await import("jspdf");

      const escaparCsv = (valor: string | number | null) => {
        let texto = String(valor ?? "");
        if (typeof valor === "string" && /^[=+\-@]/.test(texto)) {
          texto = `'${texto}`;
        }
        return `"${texto.replace(/"/g, '""')}"`;
      };
      const numeroCsv = (valor: number, decimales: number) =>
        valor.toFixed(decimales).replace(".", ",");

      const encabezado = [
        "fecha_local",
        "venta_id",
        "metodo_pago",
        "producto",
        "codigo_barras",
        "cantidad",
        "precio_unitario",
        "subtotal",
        "total_venta",
        "estado_arca_simulado",
        "cae_de_prueba",
      ];
      const filas = ventas.map((venta) =>
        [
          venta.fecha,
          String(venta.venta_id),
          venta.metodo_pago,
          venta.producto,
          venta.codigo_barras,
          numeroCsv(venta.cantidad, 3),
          numeroCsv(venta.precio_unitario, 2),
          numeroCsv(venta.subtotal, 2),
          numeroCsv(venta.total_venta, 2),
          venta.estado_arca,
          venta.cae,
        ]
          .map(escaparCsv)
          .join(";")
      );
      const csv = `\uFEFF${[encabezado.map(escaparCsv).join(";"), ...filas].join("\r\n")}`;
      const archivo = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(archivo);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = `cierre-ventas-${fechaLocal}.csv`;
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      const ventasUnicas = Array.from(
        new Map(ventas.map((venta) => [venta.venta_id, venta])).values()
      );
      const totalDia = ventasUnicas.reduce(
        (total, venta) => total + venta.total_venta,
        0
      );
      const totalesPorMetodo = new Map<string, number>();
      for (const venta of ventasUnicas) {
        totalesPorMetodo.set(
          venta.metodo_pago,
          (totalesPorMetodo.get(venta.metodo_pago) ?? 0) + venta.total_venta
        );
      }

      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const anchoPagina = pdf.internal.pageSize.getWidth();
      const altoPagina = pdf.internal.pageSize.getHeight();
      const margen = 14;
      const formatoMonto = (monto: number) =>
        `$${monto.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const escribirEncabezado = (continuacion = false) => {
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(16);
        pdf.text(
          continuacion ? "Cierre diario - detalle (continuacion)" : "Cierre diario de ventas",
          margen,
          18
        );
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(10);
        pdf.text(`zsystem | Fecha: ${fechaLocal}`, margen, 25);
        return 32;
      };

      let posicionY = escribirEncabezado();
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      pdf.text(`Ventas: ${ventasUnicas.length}`, margen, posicionY);
      posicionY += 6;
      pdf.text(`Productos vendidos: ${ventas.length}`, margen, posicionY);
      posicionY += 6;
      pdf.setFont("helvetica", "bold");
      pdf.text(`Total del dia: ${formatoMonto(totalDia)}`, margen, posicionY);
      posicionY += 10;

      pdf.setFont("helvetica", "bold");
      pdf.text("Totales por medio de pago", margen, posicionY);
      posicionY += 6;
      pdf.setFont("helvetica", "normal");
      for (const [metodo, total] of totalesPorMetodo) {
        pdf.text(`${metodo}: ${formatoMonto(total)}`, margen, posicionY);
        posicionY += 5;
      }

      posicionY += 4;
      pdf.setFont("helvetica", "bold");
      pdf.text("Detalle por producto", margen, posicionY);
      posicionY += 7;
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9);

      for (const venta of ventas) {
        const cantidad = venta.cantidad.toLocaleString("es-AR", {
          maximumFractionDigits: 3,
        });
        const detalle = pdf.splitTextToSize(
          `Venta #${venta.venta_id} | ${venta.fecha} | ${venta.producto} | ${cantidad} x ${formatoMonto(venta.precio_unitario)} | Subtotal ${formatoMonto(venta.subtotal)}`,
          anchoPagina - margen * 2
        );
        const altoDetalle = detalle.length * 4.5;

        if (posicionY + altoDetalle > altoPagina - margen) {
          pdf.addPage();
          posicionY = escribirEncabezado(true);
          pdf.setFont("helvetica", "normal");
          pdf.setFontSize(9);
        }

        pdf.text(detalle, margen, posicionY);
        posicionY += altoDetalle + 3;
      }

      if (posicionY + 10 > altoPagina - margen) {
        pdf.addPage();
        posicionY = escribirEncabezado(true);
      }
      pdf.setFont("helvetica", "italic");
      pdf.setFontSize(8);
      pdf.text(
        "Los estados y CAE de ARCA de este reporte son simulados; no es un informe fiscal.",
        margen,
        posicionY + 4,
        { maxWidth: anchoPagina - margen * 2 }
      );
      pdf.save(`cierre-ventas-${fechaLocal}.pdf`);

      setMensaje(
        `CSV y PDF diarios generados con ${ventas.length} productos vendidos.`
      );
    } catch (err) {
      setMensaje(`Error al generar el cierre diario: ${err}`);
    }
  };

  const descargarRespaldoCompleto = async () => {
    try {
      const respaldo = await crearRespaldoBaseDatos();
      const archivo = new Blob(
        [JSON.stringify(respaldo, null, 2)],
        { type: "application/json;charset=utf-8" }
      );
      const url = URL.createObjectURL(archivo);
      const enlace = document.createElement("a");
      const marcaTiempo = respaldo.generado_en
        .replace(/:/g, "-")
        .replace(/\.\d{3}Z$/, "Z");
      enlace.href = url;
      enlace.download = `zsystem-respaldo-${marcaTiempo}.json`;
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMensaje("Respaldo completo descargado. Copialo a un pendrive o disco externo.");
    } catch (err) {
      setMensaje(`Error al generar respaldo completo: ${err}`);
    }
  };

  return (
    <main
      style={{
        fontFamily: "system-ui, sans-serif",
        padding: 20,
        maxWidth: 980,
        margin: "0 auto",
        color: theme.text,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1
          style={{
            position: "fixed",
            top: 8,
            left: 12,
            zIndex: 70,
            margin: 0,
            color: theme.text,
            fontFamily: "'Trebuchet MS', 'Segoe UI', sans-serif",
            fontSize: 28,
            fontWeight: 800,
            letterSpacing: "-1px",
          }}
        >
          zsystem
        </h1>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginLeft: "auto" }}>
          <div
            role="status"
            aria-label={estaOnline ? "Conectado a internet" : "Sin conexión a internet"}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
              padding: "7px 10px",
              borderRadius: 999,
              border: `1px solid ${theme.border}`,
              background: theme.card,
              color: theme.text,
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 9,
                height: 9,
                borderRadius: "50%",
                background: estaOnline ? "#22c55e" : "#ef4444",
              }}
            />
            {estaOnline ? "Online" : "Offline"}
          </div>
          <button
            onClick={() => setDarkMode((prev) => !prev)}
            style={{
              padding: "8px 14px",
              borderRadius: 6,
              border: `1px solid ${theme.border}`,
              background: theme.card,
              color: theme.text,
              cursor: "pointer",
              fontSize: 14,
            }}
          >
            {darkMode ? "☀" : "🌙 "}
          </button>
        </div>
      </div>

      {mensajeVisible && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: "fixed",
            right: 20,
            bottom: 20,
            zIndex: 60,
            maxWidth: 420,
            padding: "12px 16px",
            borderRadius: 8,
            border: `1px solid ${theme.border}`,
            background: theme.statusBg,
            color: theme.text,
            boxShadow: "0 8px 24px rgba(0,0,0,0.2)",
          }}
        >
          {mensaje}
        </div>
      )}

      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {(["caja", "stock", "cierre"] as const).map((opcion) => (
          <button
            key={opcion}
            type="button"
            onClick={() => setVista(opcion)}
            style={{
              padding: "8px 18px",
              borderRadius: 6,
              border: `1px solid ${vista === opcion ? theme.accent : theme.border}`,
              background: vista === opcion ? theme.accent : theme.card,
              color: vista === opcion ? "#fff" : theme.text,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {opcion === "caja" ? "Caja" : opcion === "stock" ? "Stock" : "Cierre"}
          </button>
        ))}
      </div>

      {vista === "stock" ? (
        <StockView
          productos={productos}
          theme={theme}
          codigoEscaneado={codigoParaStock}
          onCodigoProcesado={() => setCodigoParaStock(null)}
          onRecargar={recargarDatos}
          onMensaje={setMensaje}
        />
      ) : vista === "cierre" ? (
        <section>
          <h2>Cierre del día</h2>
          <p style={{ color: theme.muted }}>
            Descargá el detalle de las ventas de hoy para guardarlo o subirlo a Google Drive.
          </p>
          <button
            type="button"
            onClick={exportarVentasDelDia}
            style={{
              padding: "10px 18px",
              borderRadius: 6,
              border: "none",
              background: theme.checkout,
              color: "#fff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Descargar CSV del día
          </button>
          <button
            type="button"
            onClick={descargarRespaldoCompleto}
            style={{
              display: "block",
              marginTop: 10,
              padding: "10px 18px",
              borderRadius: 6,
              border: `1px solid ${theme.border}`,
              background: theme.btnBg,
              color: theme.btnText,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Descargar respaldo completo
          </button>
          <p style={{ color: theme.muted, fontSize: 13 }}>
            Incluye productos, ventas, detalles y cola ARCA. Guardá una copia fuera de esta computadora.
          </p>
        </section>
      ) : (
        <>
          <form onSubmit={handleBuscarManual} style={{ marginBottom: 20 }}>
            <label
              htmlFor="codigo-o-busqueda-caja"
              style={{ display: "block", marginBottom: 6, color: theme.muted, fontSize: 13 }}
            >
              Escaneá un código o buscá el producto
            </label>
            <input
              id="codigo-o-busqueda-caja"
              type="text"
              value={codigoManual}
              onChange={(event) => setCodigoManual(event.target.value)}
              placeholder="Código de barras o nombre del producto"
              autoComplete="off"
              style={{
                boxSizing: "border-box",
                width: "100%",
                padding: 10,
                fontSize: 16,
                borderRadius: 6,
                border: `1px solid ${theme.border}`,
                background: theme.inputBg,
                color: theme.text,
              }}
            />
            {codigoManual.trim() && (
              <div
                role="listbox"
                aria-label="Productos encontrados"
                style={{
                  marginTop: 6,
                  overflow: "hidden",
                  border: `1px solid ${theme.border}`,
                  borderRadius: 8,
                  background: theme.card,
                }}
              >
                {productosCajaFiltrados.length === 0 ? (
                  <p style={{ margin: 0, padding: 12, color: theme.muted }}>
                    No se encontraron productos.
                  </p>
                ) : (
                  productosCajaFiltrados.map((producto) => (
                    <button
                      key={producto.id}
                      type="button"
                      role="option"
                      aria-selected={false}
                      onClick={() => {
                        agregarAlCarrito(producto, producto.es_pesable ? 0.1 : 1);
                        setCodigoManual("");
                      }}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 12,
                        width: "100%",
                        padding: "10px 12px",
                        border: "none",
                        borderBottom: `1px solid ${theme.border}`,
                        background: "transparent",
                        color: theme.text,
                        textAlign: "left",
                        cursor: "pointer",
                      }}
                    >
                      <span>
                        <strong>{producto.nombre}</strong>
                        <span style={{ display: "block", color: theme.muted, fontSize: 12 }}>
                          {producto.codigo_barras ?? "Sin código"} · Stock: {producto.stock}
                          {producto.es_pesable ? " kg" : ""}
                        </span>
                      </span>
                      <span style={{ whiteSpace: "nowrap", fontWeight: 600 }}>
                        ${producto.precio_venta.toLocaleString("es-AR")}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </form>

          <section>
            <h2>Carrito</h2>
            {carrito.length > 0 && (
              <p style={{ marginTop: -8, color: theme.muted, fontSize: 13 }}>
                Usá + y − para ajustar cantidades; en productos pesables podés ingresar los gramos exactos.
              </p>
            )}
            {carrito.length === 0 ? (
              <p style={{ color: theme.muted }}>Todavía no hay productos en la venta.</p>
            ) : (
              <div
                style={{
                  background: theme.card,
                  border: `1px solid ${theme.border}`,
                  borderRadius: 6,
                  padding: 14,
                }}
              >
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ borderBottom: `2px solid ${theme.border}`, textAlign: "left" }}>
                      <th style={{ paddingBottom: 6 }}>Producto</th>
                      <th style={{ paddingBottom: 6 }}>Cant.</th>
                      <th style={{ textAlign: "right", paddingBottom: 6 }}>Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {carrito.map(({ producto, cantidad }) => {
                      const paso = producto.es_pesable ? 0.1 : 1;
                      const cantidadMinima = paso;
                      const maximo = stockMaximoDisponible(producto);
                      const stockNegativoAutorizado =
                        stockNegativoPermitido.includes(producto.id) && cantidad > maximo;
                      const seleccionado = productoActivoId === producto.id;
                      return (
                      <tr
                        key={producto.id}
                        style={{
                          borderBottom: `1px solid ${theme.border}`,
                          background: seleccionado ? theme.statusBg : "transparent",
                        }}
                      >
                        <td style={{ padding: "8px 0" }}>
                          {producto.nombre}
                          {stockNegativoAutorizado && (
                            <div style={{ color: "#b45309", fontSize: 11 }}>
                              Stock negativo autorizado
                            </div>
                          )}
                        </td>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <button
                              type="button"
                              aria-label={`Disminuir cantidad de ${producto.nombre}`}
                              disabled={cantidad <= cantidadMinima}
                              onClick={() => cambiarCantidad(producto.id, -paso)}
                              style={{
                                width: 32,
                                height: 32,
                                padding: 0,
                                borderRadius: 6,
                                border: `1px solid ${theme.border}`,
                                background: theme.btnBg,
                                color: theme.btnText,
                                cursor: cantidad <= cantidadMinima ? "not-allowed" : "pointer",
                                opacity: cantidad <= cantidadMinima ? 0.5 : 1,
                              }}
                            >
                              −
                            </button>
                            {producto.es_pesable ? (
                              <label style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                <input
                                  type="number"
                                  min="1"
                                  step="1"
                                  aria-label={`Peso en gramos de ${producto.nombre}`}
                                  value={
                                    gramosEditados[producto.id] ??
                                    String(Math.round(cantidad * 1000))
                                  }
                                  onChange={(event) =>
                                    setGramosEditados((actuales) => ({
                                      ...actuales,
                                      [producto.id]: event.target.value,
                                    }))
                                  }
                                  onKeyDown={(event) => {
                                    if (event.key === "Enter") {
                                      event.preventDefault();
                                      event.currentTarget.blur();
                                    }
                                  }}
                                  onBlur={(event) => {
                                    const gramos = Number(event.currentTarget.value);
                                    if (!Number.isInteger(gramos) || gramos < 1) {
                                      setGramosEditados((actuales) => ({
                                        ...actuales,
                                        [producto.id]: String(Math.round(cantidad * 1000)),
                                      }));
                                      return;
                                    }
                                    establecerCantidadPesable(producto.id, gramos);
                                  }}
                                  style={{
                                    width: 76,
                                    padding: "6px 4px",
                                    borderRadius: 6,
                                    border: `1px solid ${theme.border}`,
                                    background: theme.inputBg,
                                    color: theme.text,
                                    textAlign: "right",
                                  }}
                                />
                                <span>g</span>
                              </label>
                            ) : (
                              <span style={{ minWidth: 52, textAlign: "center" }}>
                                {cantidad.toLocaleString("es-AR")} un
                              </span>
                            )}
                            <button
                              type="button"
                              aria-label={`Aumentar cantidad de ${producto.nombre}`}
                              onClick={() => cambiarCantidad(producto.id, paso)}
                              style={{
                                width: 32,
                                height: 32,
                                padding: 0,
                                borderRadius: 6,
                                border: `1px solid ${theme.border}`,
                                background: theme.btnBg,
                                color: theme.btnText,
                                cursor: "pointer",
                              }}
                            >
                              +
                            </button>
                            <button
                              type="button"
                              onClick={() => quitarDelCarrito(producto.id)}
                              style={{
                                padding: "6px 8px",
                                borderRadius: 6,
                                border: `1px solid ${theme.border}`,
                                background: "transparent",
                                color: theme.muted,
                                cursor: "pointer",
                              }}
                            >
                              Quitar
                            </button>
                          </div>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          ${(producto.precio_venta * cantidad).toLocaleString("es-AR")}
                        </td>
                      </tr>
                    )})}
                  </tbody>
                </table>

                <h3 style={{ textAlign: "right", marginTop: 16 }}>
                  Total: ${total.toLocaleString("es-AR")}
                </h3>

                <button
                  onClick={abrirModalCobro}
                  style={{
                    width: "100%",
                    padding: 12,
                    fontSize: 16,
                    fontWeight: 600,
                    background: theme.checkout,
                    color: "#fff",
                    border: "none",
                    borderRadius: 6,
                    cursor: "pointer",
                  }}
                >
                  Cobrar (F5)
                </button>

                <button
                  onClick={limpiarCarrito}
                  style={{
                    width: "100%",
                    padding: 8,
                    marginTop: 8,
                    borderRadius: 6,
                    border: `1px solid ${theme.border}`,
                    background: "transparent",
                    color: theme.muted,
                    cursor: "pointer",
                  }}
                >
                  Limpiar carrito
                </button>
              </div>
            )}
          </section>

          <section style={{ maxWidth: 760, margin: "48px auto 0" }}>
            <h2 style={{ margin: "0 0 4px", fontSize: 18 }}>Ventas recientes</h2>
            <p style={{ margin: "0 0 10px", color: theme.muted, fontSize: 12 }}>
              ARCA está en modo simulación; estos estados todavía no son aprobaciones fiscales reales.
            </p>
            {colaArca.length === 0 ? (
              <p style={{ color: theme.muted }}>No hay ventas registradas todavía.</p>
            ) : (
              <div
                tabIndex={0}
                aria-label="Ventas recientes; desplazate hacia abajo para ver anteriores"
                onScroll={(event) => {
                  const lista = event.currentTarget;
                  if (lista.scrollHeight - lista.scrollTop - lista.clientHeight < 60) {
                    void cargarMasVentas();
                  }
                }}
                style={{
                  overflowX: "auto",
                  overflowY: "auto",
                  maxHeight: 280,
                  background: theme.card,
                  border: `1px solid ${theme.border}`,
                  borderRadius: 8,
                  padding: "4px 10px",
                }}
              >
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ borderBottom: `2px solid ${theme.border}`, textAlign: "left" }}>
                      <th style={{ padding: "6px 8px 6px 0" }}>Venta #</th>
                      <th style={{ padding: "6px 8px" }}>Fecha</th>
                      <th style={{ padding: "6px 8px" }}>Medio de pago</th>
                      <th style={{ padding: "6px 8px" }}>Estado ARCA</th>
                      <th style={{ padding: "6px 0 6px 8px", textAlign: "right" }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {colaArca.map((c) => {
                      const pendiente = c.estado === "PENDIENTE";
                      const estadoVisible = pendiente
                        ? "Pendiente"
                        : c.estado === "COMPLETADA"
                          ? "Simulada (no aprobada)"
                          : c.estado;
                      return (
                        <tr key={c.id} style={{ borderBottom: `1px solid ${theme.border}` }}>
                          <td style={{ padding: "7px 8px 7px 0" }}>#{c.venta_id}</td>
                          <td style={{ padding: "7px 8px", whiteSpace: "nowrap" }}>{c.fecha}</td>
                          <td style={{ padding: "7px 8px" }}>{c.metodo_pago}</td>
                          <td style={{ padding: "7px 8px", whiteSpace: "nowrap" }}>
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                color: pendiente ? theme.text : theme.muted,
                              }}
                            >
                              <span
                                aria-hidden="true"
                                style={{
                                  width: 7,
                                  height: 7,
                                  borderRadius: "50%",
                                  background: pendiente ? "#f59e0b" : "#94a3b8",
                                }}
                              />
                              {estadoVisible}
                            </span>
                          </td>
                          <td style={{ padding: "7px 0 7px 8px", textAlign: "right" }}>
                            ${c.total.toLocaleString("es-AR")}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {cargandoMasVentas && (
                  <p style={{ margin: "8px 0 2px", color: theme.muted, textAlign: "center", fontSize: 12 }}>
                    Cargando ventas anteriores...
                  </p>
                )}
                {hayMasVentas && !cargandoMasVentas && (
                  <p style={{ margin: "8px 0 2px", color: theme.muted, textAlign: "center", fontSize: 11 }}>
                    Deslizá hacia abajo o usá ↓ para ver ventas anteriores.
                  </p>
                )}
              </div>
            )}
          </section>
        </>
      )}

      {/* Modal de Método de Pago */}
      {modalCobroAbierto && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: theme.overlay,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 50,
          }}
          onClick={() => {
            if (!procesandoCobro) setModalCobroAbierto(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: theme.card,
              border: `1px solid ${theme.border}`,
              borderRadius: 10,
              padding: 24,
              width: "100%",
              maxWidth: 440,
              boxShadow: "0 20px 40px rgba(0,0,0,0.4)",
            }}
          >
            <h2 style={{ marginTop: 0, marginBottom: 4 }}>Elegir ticket y método de pago</h2>
            <p style={{ marginTop: 0, color: theme.muted, fontSize: 13 }}>
              Usá <strong>Tab</strong> o teclas <strong>1–5</strong> • <strong>Enter</strong> confirma • <strong>Esc</strong> cancela
            </p>

            <h3 style={{ margin: "12px 0 8px", fontSize: 15 }}>Tipo de ticket</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
              {TIPOS_TICKET.map((tipo) => {
                const seleccionado = tipoTicket === tipo.id;
                return (
                  <button
                    key={tipo.id}
                    type="button"
                    disabled={!tipo.disponible}
                    aria-pressed={seleccionado}
                    onClick={() => setTipoTicket(tipo.id)}
                    style={{
                      padding: "10px 6px",
                      borderRadius: 8,
                      fontSize: 14,
                      fontWeight: seleccionado ? 700 : 500,
                      cursor: tipo.disponible ? "pointer" : "not-allowed",
                      opacity: tipo.disponible ? 1 : 0.55,
                      background: seleccionado ? theme.accent : theme.bg,
                      color: seleccionado ? "#fff" : theme.text,
                      border: seleccionado
                        ? `2px solid ${theme.accent}`
                        : `1px solid ${theme.border}`,
                    }}
                  >
                    {tipo.label}
                  </button>
                );
              })}
            </div>
            <p style={{ margin: "6px 0 12px", color: theme.muted, fontSize: 12 }}>
              Fiscal y Ambos estarán disponibles cuando la conexión real con ARCA pueda autorizar comprobantes.
            </p>

            <div
              style={{
                fontSize: 28,
                fontWeight: 700,
                textAlign: "center",
                padding: "12px 0",
                marginBottom: 16,
                borderRadius: 8,
                background: theme.bg,
                border: `1px solid ${theme.border}`,
              }}
            >
              ${total.toLocaleString("es-AR")}
            </div>

            <h3 style={{ margin: "12px 0 8px", fontSize: 15 }}>Método de pago</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {METODOS_PAGO.map((m, idx) => {
                const seleccionado = metodoPago === m.id;
                return (
                  <button
                    key={m.id}
                    ref={idx === 0 ? primerBotonRef : undefined}
                    onClick={() => setMetodoPago(m.id)}
                    onFocus={() => setMetodoPago(m.id)}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "12px 14px",
                      borderRadius: 8,
                      fontSize: 15,
                      fontWeight: seleccionado ? 700 : 500,
                      cursor: "pointer",
                      background: seleccionado ? theme.accent : theme.bg,
                      color: seleccionado ? "#fff" : theme.text,
                      border: seleccionado
                        ? `2px solid ${theme.accent}`
                        : `1px solid ${theme.border}`,
                    }}
                  >
                    <span>{m.label}</span>
                    <span
                      style={{
                        fontSize: 12,
                        padding: "2px 6px",
                        borderRadius: 4,
                        background: seleccionado ? "rgba(255,255,255,0.2)" : theme.card,
                      }}
                    >
                      {m.key}
                    </span>
                  </button>
                );
              })}
            </div>

            <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
              <button
                disabled={procesandoCobro}
                onClick={() => setModalCobroAbierto(false)}
                style={{
                  flex: 1,
                  padding: 12,
                  borderRadius: 6,
                  border: `1px solid ${theme.border}`,
                  background: "transparent",
                  color: theme.text,
                  cursor: procesandoCobro ? "not-allowed" : "pointer",
                  opacity: procesandoCobro ? 0.6 : 1,
                }}
              >
                Cancelar (Esc)
              </button>
              <button
                disabled={procesandoCobro}
                onClick={() => confirmarCobro(metodoPago)}
                style={{
                  flex: 1,
                  padding: 12,
                  borderRadius: 6,
                  border: "none",
                  background: theme.checkout,
                  color: "#fff",
                  fontWeight: 700,
                  cursor: procesandoCobro ? "not-allowed" : "pointer",
                  opacity: procesandoCobro ? 0.7 : 1,
                }}
              >
                {procesandoCobro ? "Registrando..." : "Confirmar (Enter)"}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmacionStock && (
        <div
          role="presentation"
          style={{
            position: "fixed",
            inset: 0,
            background: theme.overlay,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 80,
            padding: 20,
          }}
          onClick={cancelarStockNegativo}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="stock-warning-title"
            onClick={(event) => event.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 420,
              padding: 24,
              borderRadius: 10,
              border: `1px solid ${theme.border}`,
              background: theme.card,
              color: theme.text,
              boxShadow: "0 20px 40px rgba(0,0,0,0.4)",
            }}
          >
            <h2 id="stock-warning-title" style={{ marginTop: 0 }}>
              Stock insuficiente
            </h2>
            <p>
              <strong>{confirmacionStock.producto.nombre}</strong>
            </p>
            <p style={{ color: theme.muted }}>
              Disponible: {confirmacionStock.stockDisponible}{" "}
              {confirmacionStock.producto.es_pesable ? "kg" : "unidades"}. Solicitado:{" "}
              {confirmacionStock.cantidadSolicitada}{" "}
              {confirmacionStock.producto.es_pesable ? "kg" : "unidades"}.
            </p>
            <p>
              Si continuás, el stock quedará negativo al confirmar la venta. ¿Querés permitirlo?
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
              <button
                type="button"
                onClick={cancelarStockNegativo}
                style={{
                  padding: "10px 14px",
                  borderRadius: 6,
                  border: `1px solid ${theme.border}`,
                  background: "transparent",
                  color: theme.text,
                  cursor: "pointer",
                }}
              >
                Detener
              </button>
              <button
                type="button"
                onClick={confirmarStockNegativo}
                style={{
                  padding: "10px 14px",
                  borderRadius: 6,
                  border: "none",
                  background: "#b45309",
                  color: "#fff",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Permitir stock negativo
              </button>
            </div>
          </div>
        </div>
      )}

      {ticketImpresion && (
        <section id="ticket-impresion">
          <header style={{ textAlign: "center", marginBottom: 12 }}>
            <h1 style={{ margin: 0, fontSize: 20 }}>zsystem</h1>
            <strong>TICKET NO FISCAL</strong>
          </header>
          <div style={{ borderTop: "1px dashed #000", borderBottom: "1px dashed #000", padding: "8px 0" }}>
            <div>Venta: #{ticketImpresion.ventaId}</div>
            <div>Fecha: {ticketImpresion.fecha}</div>
            <div>Pago: {ticketImpresion.metodoPago}</div>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 8 }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>Producto</th>
                <th style={{ textAlign: "right" }}>Cant.</th>
                <th style={{ textAlign: "right" }}>Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {ticketImpresion.items.map((item, index) => (
                <tr key={`${item.nombre}-${index}`}>
                  <td style={{ padding: "4px 0" }}>
                    {item.nombre}
                    <div>
                      ${item.precioUnitario.toLocaleString("es-AR")} c/u
                    </div>
                  </td>
                  <td style={{ textAlign: "right", verticalAlign: "top" }}>
                    {item.cantidad}
                  </td>
                  <td style={{ textAlign: "right", verticalAlign: "top" }}>
                    ${item.subtotal.toLocaleString("es-AR")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <h2 style={{ textAlign: "right", borderTop: "1px dashed #000", paddingTop: 8 }}>
            Total: ${ticketImpresion.total.toLocaleString("es-AR")}
          </h2>
          <footer style={{ textAlign: "center", fontSize: 11, marginTop: 16 }}>
            <p>Comprobante de venta no fiscal.</p>
            <p>La conexión ARCA de esta versión es una simulación.</p>
          </footer>
        </section>
      )}
    </main>
  );
}




export default App;