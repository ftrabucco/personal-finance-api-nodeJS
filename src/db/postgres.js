import { Sequelize } from 'sequelize';
import logger from '../utils/logger.js';

// Configuración para PostgreSQL
const isProduction = process.env.NODE_ENV === 'production';

// En producción la password es obligatoria: no se cae a un valor por defecto conocido.
// (config/environment.js ya lo valida al arrancar la app; esto cubre scripts que
// importen este módulo sin pasar por la config.)
const dbPassword = process.env.DB_PASSWORD || (isProduction ? undefined : 'postgres123');
if (isProduction && !dbPassword) {
  throw new Error('DB_PASSWORD es requerida en producción');
}

const sequelize = new Sequelize({
  dialect: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'finanzas_personal',
  username: process.env.DB_USER || 'postgres',
  password: dbPassword,
  schema: 'finanzas',
  logging: process.env.NODE_ENV === 'development' ? console.log : false,
  timezone: '-03:00', // Asegura que las fechas se manejen en la zona horaria de Argentina
  dialectOptions: {
    useUTC: false, // No usar UTC para las fechas
    dateStrings: true, // Usar cadenas de fecha en lugar de objetos Date
    typeCast: true, // Permitir el casteo de tipos
    // SSL opcional según variable de entorno (requerido en Render, no en Docker local)
    ...(isProduction && process.env.DB_SSL !== 'false' && {
      ssl: {
        require: true,
        rejectUnauthorized: false
      }
    })
  },
  pool: {
    max: 5,
    min: 0,
    acquire: 30000,
    idle: 10000
  },
  define: {
    timestamps: true,
    underscored: true,
    schema: 'finanzas',
    createdAt: 'created_at',
    updatedAt: 'updated_at'
  }
});

// Función para conectar a la base de datos
export async function connectDatabase() {
  try {
    await sequelize.authenticate();
    logger.info('Conexión a PostgreSQL establecida correctamente');

    // Sincronizar modelos solo en desarrollo (alter:true puede destruir datos en producción)
    if (process.env.NODE_ENV === 'development') {
      await sequelize.sync({ alter: true });
      logger.info('Modelos sincronizados con PostgreSQL (development)');
    } else if (process.env.NODE_ENV !== 'test') {
      // En producción: solo sync sin alter (migraciones manejan cambios de schema)
      await sequelize.sync();
      logger.info('Modelos sincronizados con PostgreSQL (production)');
    }

    return sequelize;
  } catch (error) {
    logger.error('Error al conectar a PostgreSQL:', error);
    throw error;
  }
}

// Función para cerrar la conexión
export async function closeDatabase() {
  try {
    await sequelize.close();
    logger.info('Conexión a PostgreSQL cerrada');
  } catch (error) {
    logger.error('Error al cerrar conexión a PostgreSQL:', error);
  }
}

export default sequelize;
