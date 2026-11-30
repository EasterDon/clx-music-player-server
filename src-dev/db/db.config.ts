const connectionString = process.env.DATABASE_URL?.trim();

if (!connectionString) {
  console.error('❌ 缺少环境变量: DATABASE_URL');
  process.exit(1);
}

const configPool = {
  connectionString,
  pool: {
    min: 0,
    max: 10,
    idleTimeoutMillis: 60000,
    acquireTimeoutMillis: 60000,
    reapIntervalMillis: 1000,
  },
};

export { configPool };
