import fs from "node:fs";
import { buildSync } from "esbuild";
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import { once } from "node:events";
let src = fs
  .readFileSync("film.tsx", "utf8")
  .split("registerRoot(")[0]
  .replace(
    /^import \{[^}]*\} from "remotion";/m,
    `import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
const AbsoluteFill=({style,children})=><div style={{position:'absolute',inset:0,display:'flex',flexDirection:'column',...style}}>{children}</div>,Img='img',staticFile=x=>'public/'+x,useVideoConfig=()=>({width:innerWidth,fps:60}),useCurrentFrame=()=>window.f
const root=createRoot(document.body.appendChild(document.createElement('main')))
window.draw=n=>{window.f=n;flushSync(()=>root.render(<Film/>))}`,
  );
buildSync({
  stdin: { contents: src, resolveDir: process.cwd(), loader: "jsx" },
  bundle: true,
  loader: { ".woff2": "dataurl" },
  outfile: "bundle.js",
  define: { "process.env.NODE_ENV": '"production"' },
});
fs.writeFileSync(
  "screen.html",
  '<!doctype html><meta charset=utf-8><link rel=stylesheet href=bundle.css><body style="margin:0;overflow:hidden"><script src=bundle.js></script>',
);
const browser = await puppeteer.launch({
  executablePath:
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  args: ["--disable-dev-shm-usage"],
});
try {
  for (let id of process.env.ID ? [process.env.ID] : ["Paysage", "Vertical"]) {
    let width = id === "Paysage" ? 1920 : 1080,
      height = 3000 - width;
    let pages = await Promise.all(
      [0].map(async () => {
        let page = await browser.newPage();
        page.on("pageerror", console.log);
        console.log("ready");
        await page.setViewport({ width, height });
        console.log("viewport");
        await page.goto("file://" + process.cwd() + "/screen.html");
        console.log("goto");
        await page.evaluate(async () => {
          for (let n of [0, 450]) {
            draw(n);
            await Promise.all([...document.images].map((x) => x.decode()));
            await document.fonts.load('800 40px "Manrope Variable"');
          }
        });
        return page;
      }),
    );
    async function grab(page, n) {
      await page.evaluate(async (j) => {
        draw(j);
        await Promise.all([...document.images].map((x) => x.decode()));
      }, n);
      return page.screenshot({ type: "jpeg", quality: 94 });
    }
    if (process.argv[2]) {
      for (let n of [38, 110, 205, 290, 410, 535, 650, 760, 868, 940, 1110])
        fs.writeFileSync(
          "/tmp/v2" + id + (1000 + n) + ".jpg",
          await grab(pages[0], n),
        );
    } else {
      let ff = spawn(
        "ffmpeg",
        [
          "-y",
          "-loglevel",
          "error",
          "-f",
          "image2pipe",
          "-framerate",
          "60",
          "-vcodec",
          "mjpeg",
          "-i",
          "-",
          "-i",
          "mix.wav",
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "16",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-movflags",
          "+faststart",
          "Quottra-V2-" + id + ".mp4",
        ],
        { stdio: ["pipe", "inherit", "inherit"] },
      );
      for (let n = 0; n < 1200; n += 1) {
        for (let img of await Promise.all(
          pages.map((page, k) => grab(page, n + k)),
        ))
          if (!ff.stdin.write(img)) await once(ff.stdin, "drain");
        if (n % 120 === 0) console.log(id, n);
      }
      ff.stdin.end();
      console.log(await once(ff, "close"));
    }
    for (let p of pages) await p.close();
  }
} finally {
  await browser.close();
}
