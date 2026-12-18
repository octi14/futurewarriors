import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: { target: "es2022" },
  server: {
    port: 5173,
    open: true,
    proxy: {
      // Fuera de /api para no chocar con el backend :8787.
      "/fw-overpass": {
        target: "https://overpass.kumi.systems",
        changeOrigin: true,
        rewrite: () => "/api/interpreter",
      },
      "/fw-worldcover": {
        target: "https://esa-worldcover.s3.eu-central-1.amazonaws.com",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/fw-worldcover/, ""),
      },
      "/api": { target: "http://127.0.0.1:8787", changeOrigin: true },
    },
  },
  plugins: [
    {
      name: "fw-anims",
      configureServer(server) {
        server.middlewares.use("/__fw-anims", (req, res, next) => {
          if (req.method !== "POST") return next();
          const chunks: Buffer[] = [];
          req.on("data", (c) => chunks.push(c as Buffer));
          req.on("end", () => {
            const body = Buffer.concat(chunks).toString("utf8");
            const root = server.config.root;
            fs.writeFileSync(path.join(root, "src/data/fw-anims.json"), body);
            fs.writeFileSync(path.join(root, "public/data/fw-anims.json"), body);
            res.statusCode = 200;
            res.end("ok");
          });
        });
      },
    },
  ],
});
