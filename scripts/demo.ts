// A throwaway copy for trying things out: its own data folder and port, never the shop's real data
process.env.DATA_DIR ??= "data-demo";
process.env.PORT ??= "3100";
await import("../src/server/main.ts");
