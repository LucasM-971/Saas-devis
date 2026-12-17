import React from "react";
import {
  registerRoot,
  Composition,
  AbsoluteFill,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import "@fontsource-variable/manrope";
const cl = (x) => Math.max(0, Math.min(1, x)),
  ease = (x) => x * x * (3 - 2 * x),
  out = (x) => 1 - (1 - x) ** 4,
  lerp = (a, b, x) => a + (b - a) * x;
const row = { display: "flex", alignItems: "center", gap: 24 },
  blue = "#4352f5",
  ink = "#101431",
  green = "#60f9d3";
const box = (x = 0, y = 0, z = 1, r = 0) => ({
  position: "absolute",
  left: "50%",
  top: "50%",
  transform:
    "translate(-50%,-50%) translate(" +
    x +
    "px," +
    y +
    "px) rotate(" +
    r +
    "deg) scale(" +
    z +
    ")",
});
const icon = (name, size = 52, color = "currentColor") => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={1.7}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path
      d={
        {
          logo: "M13 3H6Q5 3 5 4V20Q5 21 6 21H18Q19 21 19 20V9L13 3V9H19 M8 12H12 M8 16L10.5 18.5L16 13",
          msg: "M5 18H3V4H21V18H11L5 22Z M7 9H17M7 13H14",
          check: "M4 13L10 19L21 5",
          arrow: "M3 12H21M14 5L21 12L14 19",
          send: "M2 10L22 2L14 22L10 14Z M10 14L22 2",
          house: "M2 11L12 3L22 11 M5 10V21H19V10 M10 21V15H14V21",
        }[name]
      }
    />
  </svg>
);
const mark = (n) => (
  <div
    style={{
      ...row,
      justifyContent: "center",
      width: n,
      height: n,
      borderRadius: n * 0.265,
      background: "linear-gradient(145deg,#8aaaff,#4056f6 50%,#3134af)",
      color: "#fff",
      boxShadow: "inset 0 2px 4px #ffffffbb,0 12px 40px #384ff855",
    }}
  >
    {icon("logo", n * 0.88)}
  </div>
);
function Film() {
  const { width: W, height: H0, fps } = useVideoConfig(),
    v = W < 1500,
    H = v ? 1920 : 1080,
    t = useCurrentFrame() / fps;
  const p = (a, d = 0.45) => ease(cl((t - a) / d)),
    q = (a, d = 0.54) => out(cl((t - a) / d)),
    pulse = (a) => Math.exp(-((t - a) ** 2) * 44);
  const rise = (a, b = 70) => ({
      transform: "translateY(" + b * (1 - q(a)) + "px)",
      opacity: q(a),
    }),
    title = (words, a, size = 110, c = "white") => (
      <div
        style={{
          fontWeight: 800,
          fontSize: size,
          lineHeight: 1.18,
          letterSpacing: -size * 0.063,
          color: c,
          whiteSpace: "nowrap",
        }}
      >
        {words.split(" ").map((w, k) => (
          <span
            key={k}
            style={{
              display: "inline-block",
              marginRight: ".19em",
              ...rise(a + k * 0.064, 100),
            }}
          >
            {w}
          </span>
        ))}
      </div>
    );
  let collapse = p(3.43, 0.57),
    intro = p(4.95, 0.75),
    paper = p(9.1, 0.63),
    fly = p(13.76, 0.66),
    finish = p(15.7, 0.67),
    light = intro * (1 - p(14.03, 0.53));
  let cx = lerp(0, v ? 0 : 412, intro) * (1 - paper),
    cy = lerp(0, v ? 110 : 0, intro) * (1 - paper);
  const logo = (size) => (
    <div
      style={{
        ...row,
        fontSize: size,
        letterSpacing: -size * 0.069,
        justifyContent: "center",
        fontWeight: 800,
      }}
    >
      {mark(size)}Quottra
    </div>
  );
  return (
    <AbsoluteFill
      style={{
        background: "#050715",
        overflow: "hidden",
        color: "white",
        fontFamily: "Manrope Variable",
        fontWeight: 700,
        textAlign: "center",
        whiteSpace: "nowrap",
      }}
    >
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(ellipse at " +
            (25 + 23 * Math.sin(t * 1.1)) +
            "% 110%,#374bc2,transparent 58%),radial-gradient(ellipse at 92% 10%,#331775,transparent 51%)",
        }}
      />
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(145deg,#e1eaff,#fafaff 43%,#c6cdff 85%,#a1f2ff)",
          opacity: light,
        }}
      />
      <AbsoluteFill
        style={{
          backgroundImage:
            "linear-gradient(#899bf627 1px,transparent 1px),linear-gradient(90deg,#899bf627 1px,transparent 1px)",
          backgroundSize: "100px 100px",
          transform: "scale(1.3) translateY(" + ((t * 14) % 100) + "px)",
          maskImage: "radial-gradient(ellipse,black,transparent 76%)",
        }}
      />
      <svg
        style={{ ...box(0, 0), opacity: 0.86 }}
        width={W}
        height={H}
        viewBox="-960 -540 1920 1080"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id="wave">
            <stop stopColor="#428eff" stopOpacity="0" />
            <stop offset=".27" stopColor="#625dff" />
            <stop offset=".54" stopColor="#9ccaff" />
            <stop offset=".75" stopColor="#9c71ff" />
            <stop offset="1" stopColor="#515dfb" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g
          transform={
            "rotate(" +
            (-11 +
              9 * Math.sin(t * 0.85) +
              53 * collapse -
              80 * intro +
              64 * finish) +
            ") translate(0 " +
            (270 - 300 * p(3.25, 0.78) + 350 * intro - 250 * finish) +
            ")"
          }
        >
          {Array.from({ length: 34 }, (_, k) => (
            <path
              key={k}
              d={
                "M-1550 " +
                (k * 14 - 250) +
                " C-350 " +
                (-850 + 14 * k + 185 * Math.sin(t + k * 0.034)) +
                " 150 " +
                (850 - 19 * k + 150 * Math.sin(t * 0.8)) +
                " 1550 " +
                (-600 + k * 24)
              }
              stroke="url(#wave)"
              fill="none"
              strokeWidth={k === 0 ? 4 : 1.45}
              opacity={0.72 - k * 0.017}
            />
          ))}
        </g>
      </svg>
      {t < 4.2 && (
        <>
          <div
            style={{
              ...box(
                0,
                -95 * p(0.65, 0.5),
                (0.88 + 0.12 * q(-0.05)) * (1 - 0.83 * collapse),
              ),
              opacity: (1 - collapse) * (1 - p(1.86, 0.28)),
            }}
          >
            <svg
              style={box(
                0,
                0,
                1,
                -85 + 85 * q(0, 0.98) + t * 5 + 180 * collapse,
              )}
              width="940"
              height="940"
              viewBox="-470 -470 940 940"
            >
              {Array.from({ length: 120 }, (_, k) => (
                <path
                  key={k}
                  transform={"rotate(" + 3 * k + ")"}
                  d={"M0 -433V" + (k % 10 ? -418 : -389)}
                  stroke={k < 10 + q(0, 1) * 90 ? "#accaff" : "#ffffff44"}
                  strokeWidth={k % 10 ? 2 : 5}
                  opacity={0.35 + 0.65 * (k % 10 === 0 ? 1 : 0)}
                />
              ))}
              <circle
                r="456"
                fill="none"
                stroke="#847cff"
                strokeWidth="4"
                strokeDasharray={2865 * q(0, 1.3) + " 3000"}
              />
            </svg>
            <div
              style={{
                fontSize: 202,
                fontWeight: 700,
                letterSpacing: -15,
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.2,
              }}
            >
              {t < 0.35 ? "21:5" + Math.floor(6 + (3 * t) / 0.35) : "22:00"}
            </div>
            {title("Encore des devis ?", 0.86, 70, "#bed1ff")}
          </div>
          {[
            "Peinture • 45 m²",
            "Isolation • 80 m²",
            "Carrelage • 32 m²",
            "Façade • 90 m²",
          ].map((m, k) => {
            let a = 0.68 + 0.28 * k,
              u = q(a),
              side = k % 2 ? 1 : -1,
              y =
                (k < 2 ? -1 : 1) *
                (v ? 390 + (k % 2) * 213 : k < 2 ? 330 : 300);
            return (
              <div
                key={m}
                style={{
                  ...box(
                    side * ((v ? 160 : 615) + 320 * (1 - u)) * (1 - collapse),
                    (y + 15 * Math.sin(t * 4 + k)) * (1 - collapse),
                    (0.74 + 0.26 * u) * (1 - collapse),
                    side * (6 + 4 * Math.sin(t * 2 + k) + 30 * collapse),
                  ),
                  opacity: u * (1 - collapse),
                  ...row,
                  padding: "26px 34px",
                  background: "linear-gradient(120deg,#ffffff,#dee4ff)",
                  color: ink,
                  borderRadius: 34,
                  boxShadow: "0 25px 65px #03052366",
                  textAlign: "left",
                }}
              >
                <div
                  style={{
                    padding: 18,
                    background: "#cdd8ff",
                    color: blue,
                    borderRadius: 24,
                    display: "flex",
                  }}
                >
                  {icon("msg")}
                </div>
                <div style={{ fontSize: 35, letterSpacing: -1 }}>
                  <div style={{ fontSize: 23, color: blue, marginBottom: 5 }}>
                    Demande de devis
                  </div>
                  {m}
                </div>
              </div>
            );
          })}
          <div
            style={{
              ...box(0, v ? 0 : 0, 0.84 + 0.16 * q(1.97)),
              opacity: q(1.97) * (1 - collapse),
            }}
          >
            {title("Et vos soirées ?", 1.98, v ? 108 : 156, green)}
          </div>
        </>
      )}
      {t > 3.5 && t < 5.7 && (
        <div
          style={{
            ...box(
              0,
              0,
              0.27 + 0.73 * q(3.72) + intro * 1.6,
              -18 * (1 - q(3.72)),
            ),
            opacity: q(3.72) * (1 - intro),
          }}
        >
          {logo(v ? 157 : 191)}
        </div>
      )}
      {t > 4.9 && t < 9.78 && (
        <div
          style={{
            ...box(v ? 0 : -458, v ? -485 : 0, 1 - 0.12 * paper),
            opacity: 1 - paper,
            textAlign: v ? "center" : "left",
          }}
        >
          {title("Tout commence", 5.04, v ? 92 : 87, ink)}
          {title("par un échange.", 5.22, v ? 92 : 87, blue)}
        </div>
      )}
      {t > 4.95 && t < 14.5 && (
        <div
          style={{
            ...box(
              cx + fly * W,
              cy - 300 * fly,
              (0.63 + 0.37 * intro) * (1 - fly * 0.76),
              -6 * (1 - paper) + 4 * Math.sin(1.5 * t) * (1 - paper) - 23 * fly,
            ),
            width: 764 + paper * 110,
            height: 690 + paper * 54,
            borderRadius: 52,
            background: "linear-gradient(145deg,white,#f9faff)",
            border: "3px solid white",
            boxShadow: "0 48px 98px #3a38b73b,0 9px 22px #1d237212",
            opacity: intro * (1 - fly),
            color: ink,
          }}
        >
          <div
            style={{
              ...row,
              position: "absolute",
              top: 44,
              left: 47,
              right: 47,
              fontSize: 38,
              letterSpacing: -1.6,
            }}
          >
            {mark(67)}
            {paper < 0.5 ? "Assistant Quottra" : "Devis n° 042"}
            <div
              style={{
                marginLeft: "auto",
                fontSize: 25,
                color: paper < 0.5 ? "#008976" : "#845516",
                background: paper < 0.5 ? "#d8fbf2" : "#fff0c8",
                borderRadius: 40,
                padding: "11px 22px",
                letterSpacing: 0,
              }}
            >
              {paper < 0.5 ? "● En ligne" : "Brouillon"}
            </div>
          </div>
          {[6.39, 7.77].map((a, j) => (
            <div
              key={a}
              style={{
                ...box(j ? 239 : -244, j ? 215 : 61),
                ...row,
                gap: 12,
                background: "#eef1ff",
                padding: 27,
                borderRadius: 44,
                opacity: q(a, 0.17) * (1 - p(j ? 8.06 : 6.91, 0.15)),
              }}
            >
              {[0, 1, 2].map((k) => (
                <div
                  key={k}
                  style={{
                    background: blue,
                    width: 17,
                    height: 17,
                    borderRadius: 30,
                    transform:
                      "translateY(" + 7 * Math.sin(16 * t - k * 1.6) + "px)",
                  }}
                />
              ))}
            </div>
          ))}
          {[
            "Je veux isoler mes combles.",
            "Quelle surface au sol ?",
            "80 m²",
          ].map((m, k) => {
            let a = [5.62, 7.04, 8.18][k],
              u = q(a),
              x = [46, -90, 242][k],
              y = [-93, 61, 215][k];
            return (
              <div
                key={k}
                style={{
                  ...box(
                    lerp(x + (k === 1 ? -130 : 130) * (1 - u), -262, paper),
                    lerp(y, -25, paper),
                    0.78 + 0.22 * u,
                  ),
                  padding: "30px 36px",
                  borderRadius: 33,
                  fontSize: 40,
                  letterSpacing: -1.35,
                  opacity: u * (k === 2 ? 1 : 1 - paper),
                  background: k === 1 ? "#e6ebff" : blue,
                  color: k === 1 ? ink : "white",
                }}
              >
                {m}
              </div>
            );
          })}
          {t > 9.2 && (
            <>
              <div
                style={{
                  ...box(0, -153),
                  ...row,
                  opacity: paper,
                  fontSize: 47,
                  letterSpacing: -2,
                  width: 700,
                }}
              >
                {icon("house", 53, blue)}Isolation des combles
              </div>
              <div
                style={{
                  ...box(114, -25),
                  ...row,
                  fontSize: 43,
                  opacity: q(9.66),
                  gap: 33,
                }}
              >
                ×
                <span
                  style={{
                    ...rise(9.6),
                    background: "#e7ebff",
                    color: blue,
                    borderRadius: 33,
                    padding: "28px 42px",
                  }}
                >
                  25 € / m²
                </span>
              </div>
              <div
                style={{
                  ...box(0, 119),
                  width: 700,
                  borderTop: "2px dashed #c3ceea",
                  ...row,
                  justifyContent: "space-between",
                  paddingTop: 20,
                  fontSize: 36,
                  opacity: q(10.13),
                }}
              >
                Total HT{" "}
                <b style={{ fontSize: 80, letterSpacing: -4 }}>
                  {Math.round(2000 * q(10.15, 0.88)).toLocaleString("fr-FR")} €
                </b>
              </div>
              <div
                style={{
                  ...box(0, 266, 1 - 0.07 * pulse(13.7)),
                  width: 700,
                  height: 108,
                  ...row,
                  justifyContent: "center",
                  fontSize: 38,
                  borderRadius: 29,
                  color: "white",
                  background: "linear-gradient(100deg,#364be9,#6753fa)",
                  opacity: q(11.45),
                }}
              >
                Envoyer le devis {icon("send", 42)}
              </div>
              <svg
                style={{
                  ...box(485 - 262 * q(12.44, 1), 456 - 165 * q(12.44, 1)),
                  opacity: q(12.43),
                }}
                width="80"
                height="94"
                viewBox="0 0 80 94"
              >
                <path
                  d="M5 6L68 57L39 59L20 85Z"
                  fill={ink}
                  stroke="white"
                  strokeWidth="5"
                />
              </svg>
            </>
          )}
        </div>
      )}
      {t > 9.15 && t < 14.2 && (
        <div
          style={{
            ...box(0, v ? -545 : -450),
            opacity: (1 - fly) * (1 - p(11.71, 0.29) + p(12, 0.21)),
          }}
        >
          {t < 12
            ? title("Vos tarifs. Votre devis.", 9.25, 76, ink)
            : title("À vous de valider.", 12, 78, ink)}
        </div>
      )}
      {t > 13.68 && t < 14.56 && (
        <div
          style={{
            ...box(
              150 + W * 0.55 * p(13.69, 0.75),
              220 - H * 0.58 * p(13.69, 0.75),
              0.4 + 1.6 * q(13.72),
              10,
            ),
            opacity: q(13.69, 0.2) * (1 - p(14.2, 0.35)),
            color: blue,
          }}
        >
          {icon("send", 122)}
        </div>
      )}
      {t > 13.95 && t < 16.6 && (
        <div
          style={{
            ...box(0, 0, 0.8 + 0.2 * q(14.05) + finish * 0.7),
            opacity: q(14.03) * (1 - finish),
          }}
        >
          <div
            style={{
              ...box(0, -70),
              width: 276,
              height: 276,
              borderRadius: "50%",
              boxShadow: "0 0 90px #52efc64d",
              background: green,
              ...row,
              justifyContent: "center",
              color: ink,
            }}
          >
            <svg width="176" height="176" viewBox="0 0 100 100">
              <path
                d="M14 53L40 78L88 23"
                stroke={ink}
                fill="none"
                strokeWidth="10"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={115 * p(14.25, 0.48) + " 125"}
              />
            </svg>
          </div>
          {[0, 1, 2].map((k) => (
            <div
              key={k}
              style={{
                ...box(0, -70, 0.4 + q(14.2 + k * 0.13, 1.48) * 1.8),
                width: 420,
                height: 420,
                border: "3px solid " + green,
                borderRadius: "50%",
                opacity: 0.72 * (1 - p(14.2 + k * 0.13, 1.25)),
              }}
            />
          ))}
          <div style={box(0, 207)}>{title("Devis envoyé.", 14.43, 108)}</div>
        </div>
      )}
      {t > 15.68 && (
        <div
          style={{
            ...box(0, 0, 0.85 + 0.15 * finish + 0.02 * p(16.5, 3.5)),
            opacity: finish,
          }}
        >
          {logo(v ? 120 : 106)}
          <div style={{ margin: "52px 0 48px" }}>
            {title("14 jours gratuits.", 16.24, v ? 103 : 143)}
            {title("Sans carte bancaire.", 16.63, 57, "#c5ceff")}
          </div>
          <div
            style={{
              ...row,
              ...rise(17.23),
              background: green,
              color: ink,
              boxShadow: "0 0 66px #52ffda45",
              fontSize: 48,
              borderRadius: 80,
              padding: "31px 59px",
              width: "fit-content",
              margin: "auto",
              letterSpacing: -2,
            }}
          >
            Créer mon compte{" "}
            <div
              style={{
                display: "flex",
                transform: "translateX(" + 9 * Math.sin(6 * t) + "px)",
              }}
            >
              {icon("arrow")}
            </div>
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
}
registerRoot(() => (
  <>
    {["Paysage", "Vertical"].map((id, k) => (
      <Composition
        key={id}
        id={id}
        component={Film}
        width={k ? 1080 : 1920}
        height={k ? 1920 : 1080}
        fps={60}
        durationInFrames={1200}
      />
    ))}
  </>
));
