import Database from "@tauri-apps/plugin-sql";

export interface Producto {
  id: number;
  codigo_barras: string | null;
  nombre: string;
  precio_venta: number;
  precio_costo: number;
  stock: number;
  es_pesable: number; // 0 = unidad, 1 = kg (balanza)
  iva_alicuota: number;
  activo: number;
}

let dbInstance: Database | null = null;

export async function getDb(): Promise<Database> {
  if (dbInstance) return dbInstance;

  const db = await Database.load("sqlite:pos.db");

  await db.execute("PRAGMA journal_mode = WAL;");
  await db.execute("PRAGMA foreign_keys = ON;");

  await db.execute(`
    CREATE TABLE IF NOT EXISTS productos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codigo_barras TEXT UNIQUE,
      nombre TEXT NOT NULL,
      precio_venta REAL NOT NULL,
      precio_costo REAL DEFAULT 0,
      stock REAL DEFAULT 0,
      es_pesable INTEGER DEFAULT 0,
      iva_alicuota REAL DEFAULT 21.0,
      activo INTEGER DEFAULT 1,
      actualizado_en DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS ventas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha DATETIME DEFAULT CURRENT_TIMESTAMP,
      total REAL NOT NULL,
      metodo_pago TEXT NOT NULL,
      tipo_comprobante TEXT,
      punto_venta INTEGER,
      nro_comprobante INTEGER,
      cae TEXT,
      cae_vto TEXT,
      estado_arca TEXT DEFAULT 'PENDIENTE',
      cliente_doc_tipo INTEGER DEFAULT 99,
      cliente_doc_nro TEXT DEFAULT '0'
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS detalle_venta (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      venta_id INTEGER NOT NULL,
      producto_id INTEGER,
      descripcion TEXT NOT NULL,
      cantidad REAL NOT NULL,
      precio_unitario REAL NOT NULL,
      subtotal REAL NOT NULL,
      iva_alicuota REAL DEFAULT 21.0,
      FOREIGN KEY (venta_id) REFERENCES ventas(id) ON DELETE CASCADE,
      FOREIGN KEY (producto_id) REFERENCES productos(id)
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS cola_arca (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      venta_id INTEGER NOT NULL UNIQUE,
      intentos INTEGER DEFAULT 0,
      ultimo_error TEXT,
      proximo_reintento DATETIME DEFAULT CURRENT_TIMESTAMP,
      estado TEXT DEFAULT 'PENDIENTE',
      FOREIGN KEY (venta_id) REFERENCES ventas(id) ON DELETE CASCADE
    );
  `);

  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_productos_codigo ON productos(codigo_barras);"
  );
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_ventas_estado_arca ON ventas(estado_arca);"
  );

  // Cargar productos de prueba si la tabla está vacía
  const count = await db.select<{ total: number }[]>(
    "SELECT COUNT(*) as total FROM productos"
  );

  if (count[0]?.total === 0) {
    const pruebas = [
      ["7790895000997", "Coca-Cola 1.5L", 2800, 1900, 24, 0, 21.0],
      ["7791293022618", "Alfajor Triple Chocolate", 1200, 750, 50, 0, 21.0],
      ["7790040123456", "Yerba Mate 500g", 2600, 1800, 15, 0, 21.0],
      ["7790387012345", "Galletitas Surtidas", 1500, 950, 30, 0, 21.0],
      [null, "Queso Cremoso (x kg)", 9500, 6800, 10.5, 1, 21.0],
    ];

    for (const p of pruebas) {
      await db.execute(
        `INSERT INTO productos (codigo_barras, nombre, precio_venta, precio_costo, stock, es_pesable, iva_alicuota)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        p
      );
    }
  }

  dbInstance = db;
  return db;
}

export async function listarProductos(): Promise<Producto[]> {
  const db = await getDb();
  return db.select<Producto[]>(
    "SELECT * FROM productos WHERE activo = 1 ORDER BY nombre ASC"
  );
}

export async function buscarPorCodigo(codigo: string): Promise<Producto | null> {
  const db = await getDb();
  const rows = await db.select<Producto[]>(
    "SELECT * FROM productos WHERE codigo_barras = $1 AND activo = 1 LIMIT 1",
    [codigo.trim()]
  );
  return rows[0] ?? null;
}

export interface CrearProductoInput {
  codigo_barras: string | null;
  nombre: string;
  precio_venta: number;
  stock: number;
  es_pesable: number;
  iva_alicuota: number;
}

export async function crearProducto(producto: CrearProductoInput): Promise<void> {
  const nombre = producto.nombre.trim();
  const codigo = producto.codigo_barras?.trim() || null;

  if (!nombre) {
    throw new Error("El nombre del producto es obligatorio.");
  }
  if (!Number.isFinite(producto.precio_venta) || producto.precio_venta < 0) {
    throw new Error("El precio de venta debe ser un número válido y no negativo.");
  }
  if (!Number.isFinite(producto.stock)) {
    throw new Error("El stock debe ser un número válido.");
  }
  if (producto.es_pesable !== 0 && producto.es_pesable !== 1) {
    throw new Error("El tipo de producto debe ser unidad o pesable.");
  }
  if (!Number.isFinite(producto.iva_alicuota)) {
    throw new Error("La alícuota de IVA debe ser un número válido.");
  }

  const db = await getDb();
  await db.execute(
    `INSERT INTO productos
     (codigo_barras, nombre, precio_venta, stock, es_pesable, iva_alicuota)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      codigo,
      nombre,
      producto.precio_venta,
      producto.stock,
      producto.es_pesable,
      producto.iva_alicuota,
    ]
  );
}

export async function actualizarStockYPrecio(
  productoId: number,
  stock: number,
  precioVenta: number
): Promise<void> {
  if (!Number.isInteger(productoId) || productoId <= 0) {
    throw new Error("El ID del producto no es válido.");
  }
  if (!Number.isFinite(stock)) {
    throw new Error("El stock debe ser un número válido.");
  }
  if (!Number.isFinite(precioVenta) || precioVenta < 0) {
    throw new Error("El precio de venta debe ser un número válido y no negativo.");
  }

  const db = await getDb();
  const result = await db.execute(
    `UPDATE productos
     SET stock = $1, precio_venta = $2, actualizado_en = CURRENT_TIMESTAMP
     WHERE id = $3 AND activo = 1`,
    [stock, precioVenta, productoId]
  );

  if (result.rowsAffected === 0) {
    throw new Error(`No se encontró el producto activo #${productoId}.`);
  }
}

export async function eliminarProducto(productoId: number): Promise<void> {
  if (!Number.isInteger(productoId) || productoId <= 0) {
    throw new Error("El ID del producto no es válido.");
  }

  const db = await getDb();
  const result = await db.execute(
    `UPDATE productos
     SET activo = 0, actualizado_en = CURRENT_TIMESTAMP
     WHERE id = $1 AND activo = 1`,
    [productoId]
  );

  if (result.rowsAffected === 0) {
    throw new Error(`No se encontró el producto activo #${productoId}.`);
  }
}


export interface ItemVentaInput {
  producto: Producto;
  cantidad: number;
}

export interface VentaPendienteArca {
  id: number;
  venta_id: number;
  total: number;
  metodo_pago: string;
  estado: string;
  intentos: number;
  fecha: string;
  cae: string | null;
}

export interface VentaDiariaDetalle {
  fecha: string;
  venta_id: number;
  metodo_pago: string;
  estado_arca: string;
  cae: string | null;
  codigo_barras: string | null;
  producto: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  total_venta: number;
}

export interface RespaldoBaseDatos {
  formato: "zsystem-respaldo";
  version: 1;
  generado_en: string;
  tablas: {
    productos: Producto[];
    ventas: Record<string, unknown>[];
    detalle_venta: Record<string, unknown>[];
    cola_arca: Record<string, unknown>[];
  };
}

export async function crearRespaldoBaseDatos(): Promise<RespaldoBaseDatos> {
  const db = await getDb();
  const [productos, ventas, detallesVenta, colaArca] = await Promise.all([
    db.select<Producto[]>("SELECT * FROM productos ORDER BY id"),
    db.select<Record<string, unknown>[]>("SELECT * FROM ventas ORDER BY id"),
    db.select<Record<string, unknown>[]>("SELECT * FROM detalle_venta ORDER BY id"),
    db.select<Record<string, unknown>[]>("SELECT * FROM cola_arca ORDER BY id"),
  ]);

  return {
    formato: "zsystem-respaldo",
    version: 1,
    generado_en: new Date().toISOString(),
    tablas: {
      productos,
      ventas,
      detalle_venta: detallesVenta,
      cola_arca: colaArca,
    },
  };
}

export async function listarVentasDelDia(
  fechaLocal: string
): Promise<VentaDiariaDetalle[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaLocal)) {
    throw new Error("La fecha del cierre debe tener formato AAAA-MM-DD.");
  }

  const db = await getDb();
  return db.select<VentaDiariaDetalle[]>(
    `SELECT
       datetime(v.fecha, 'localtime') AS fecha,
       v.id AS venta_id,
       v.metodo_pago,
       v.estado_arca,
       v.cae,
       p.codigo_barras,
       d.descripcion AS producto,
       d.cantidad,
       d.precio_unitario,
       d.subtotal,
       v.total AS total_venta
     FROM ventas v
     INNER JOIN detalle_venta d ON d.venta_id = v.id
     LEFT JOIN productos p ON p.id = d.producto_id
     WHERE date(v.fecha, 'localtime') = $1
     ORDER BY v.id, d.id`,
    [fechaLocal]
  );
}

export async function registrarVenta(
  items: ItemVentaInput[],
  metodoPago: string,
  productosConStockNegativoPermitido: number[] = []
): Promise<number> {
  const db = await getDb();
  const idsConStockNegativoPermitido = new Set(productosConStockNegativoPermitido);

  if (items.length === 0) {
    throw new Error("El carrito está vacío.");
  }

  const cantidadesPorProducto = new Map<
    number,
    { nombre: string; cantidad: number }
  >();
  for (const { producto, cantidad } of items) {
    if (!Number.isFinite(cantidad) || cantidad <= 0) {
      throw new Error(`La cantidad de "${producto.nombre}" no es válida.`);
    }

    const existente = cantidadesPorProducto.get(producto.id);
    cantidadesPorProducto.set(producto.id, {
      nombre: producto.nombre,
      cantidad: (existente?.cantidad ?? 0) + cantidad,
    });
  }

  for (const [productoId, solicitado] of cantidadesPorProducto) {
    const productosActuales = await db.select<{ nombre: string; stock: number }[]>(
      "SELECT nombre, stock FROM productos WHERE id = $1 AND activo = 1",
      [productoId]
    );
    const productoActual = productosActuales[0];
    if (!productoActual) {
      throw new Error(`El producto "${solicitado.nombre}" ya no está disponible.`);
    }

    const stockDisponible = Math.max(0, productoActual.stock);
    if (
      solicitado.cantidad > stockDisponible + 0.000000001 &&
      !idsConStockNegativoPermitido.has(productoId)
    ) {
      throw new Error(
        `Stock insuficiente para "${productoActual.nombre}". Disponible: ${stockDisponible}; solicitado: ${solicitado.cantidad}.`
      );
    }
  }

  const total = Number(
    items
      .reduce((acc, item) => acc + item.producto.precio_venta * item.cantidad, 0)
      .toFixed(2)
  );

  // 1. Insertar cabecera de venta
  const resVenta = await db.execute(
    `INSERT INTO ventas (total, metodo_pago, tipo_comprobante, estado_arca)
     VALUES ($1, $2, 'B', 'PENDIENTE')`,
    [total, metodoPago]
  );

  const ventaId = resVenta.lastInsertId;
  if (!ventaId) {
    throw new Error("No se pudo obtener el ID de la venta.");
  }

  // 2. Insertar ítems y descontar stock
  for (const { producto, cantidad } of items) {
    const subtotal = Number((producto.precio_venta * cantidad).toFixed(2));

    await db.execute(
      `INSERT INTO detalle_venta
       (venta_id, producto_id, descripcion, cantidad, precio_unitario, subtotal, iva_alicuota)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        ventaId,
        producto.id,
        producto.nombre,
        cantidad,
        producto.precio_venta,
        subtotal,
        producto.iva_alicuota,
      ]
    );

    await db.execute(
      "UPDATE productos SET stock = ROUND(stock - $1, 3) WHERE id = $2",
      [cantidad, producto.id]
    );
  }

  // 3. Encolar para el worker offline de ARCA
  await db.execute(
    `INSERT INTO cola_arca (venta_id, estado)
     VALUES ($1, 'PENDIENTE')`,
    [ventaId]
  );

  await db.execute("PRAGMA journal_mode = WAL;");
  await db.execute("PRAGMA busy_timeout = 5000;");
  await db.execute("PRAGMA foreign_keys = ON;");

  

  return ventaId;
}

export async function listarColaArca(
  limite = 10,
  desplazamiento = 0
): Promise<VentaPendienteArca[]> {
  if (!Number.isInteger(limite) || limite <= 0) {
    throw new Error("El límite de ventas debe ser un entero positivo.");
  }
  if (!Number.isInteger(desplazamiento) || desplazamiento < 0) {
    throw new Error("El desplazamiento de ventas no puede ser negativo.");
  }

  const db = await getDb();
  return db.select<VentaPendienteArca[]>(
    `
    SELECT
      c.id,
      c.venta_id,
      v.total,
      v.metodo_pago,
      c.estado,
      c.intentos,
      v.fecha,
      v.cae
    FROM cola_arca c
    INNER JOIN ventas v ON v.id = c.venta_id
    ORDER BY c.id DESC
    LIMIT $1 OFFSET $2
  `,
    [limite, desplazamiento]
  );

  
}


export interface PendienteArcaItem {
  cola_id: number;
  venta_id: number;
  total: number;
  intentos: number;
}

export async function obtenerPendientesArca(
  limite = 5
): Promise<PendienteArcaItem[]> {
  const db = await getDb();
  return db.select<PendienteArcaItem[]>(
    `
    SELECT c.id as cola_id, c.venta_id, v.total, c.intentos
    FROM cola_arca c
    INNER JOIN ventas v ON v.id = c.venta_id
    WHERE c.estado = 'PENDIENTE'
    ORDER BY c.id ASC
    LIMIT $1
  `,
    [limite]
  );
}

export async function marcarVentaFacturada(
  colaId: number,
  ventaId: number,
  cae: string,
  caeVto: string
): Promise<void> {
  const db = await getDb();
  await db.execute(
    `UPDATE ventas
     SET estado_arca = 'FACTURADA', cae = $1, cae_vto = $2
     WHERE id = $3`,
    [cae, caeVto, ventaId]
  );
  await db.execute(
    `UPDATE cola_arca
     SET estado = 'COMPLETADA', ultimo_error = NULL
     WHERE id = $1`,
    [colaId]
  );
}

export async function registrarFalloColaArca(
  colaId: number,
  error: string
): Promise<void> {
  const db = await getDb();
  await db.execute(
    `UPDATE cola_arca
     SET intentos = intentos + 1,
         ultimo_error = $1,
         estado = 'PENDIENTE'
     WHERE id = $2`,
    [error, colaId]
  );
}











