import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
	worker: {
		name: "vite-react-shadcn-demo",
		compatibilityDate: "2026-12-01",
		entrypoint: "worker/index.ts",
		env: {
			DB: bindings.d1({ name: "sklad-db", id: "a6db591f-6af3-424e-aed6-4e5d765c365f" }),
			IMAGES: bindings.kv({ id: "6a0494a63c064a3c91cd4d3008c349f6" }),
			// Модели работают только в Cloudflare, поэтому и npm run dev обращается туда
			AI: bindings.ai({ dev: { remote: true } }),
			ASSETS: bindings.assets(),
			APP_PASSWORD: bindings.secret(),
		},
		exports: {
			StockRoom: exports.durableObject({ storage: "sqlite" }),
		},
		observability: {
			enabled: true,
		},
		assets: {
			notFoundHandling: "single-page-application",
			runWorkerFirst: true,
		},
	},
});