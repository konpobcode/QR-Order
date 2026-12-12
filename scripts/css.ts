// Builds src/web/assets/app.css with the Tailwind CLI (only needed after changing a page's classes)
import { $ } from "bun";
await $`bunx @tailwindcss/cli -i src/web/styles.css -o src/web/assets/app.css --minify`;
