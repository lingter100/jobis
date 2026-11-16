/** 팀 디자인 시안의 도토리 다람쥐 (한 장의 벡터). 부분마다 id가 있어 상태별로 따로 움직인다. */
export const SQUIRREL_SVG = `
<svg viewBox="30 60 400 420" xmlns="http://www.w3.org/2000/svg" class="sq">
  <defs>
    <linearGradient id="tint" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#a6e3d8"/><stop offset=".5" stop-color="#bfece3"/><stop offset="1" stop-color="#f6f4ee" stop-opacity="0"/>
    </linearGradient>
    <clipPath id="sil"><path id="silPath" d="M108,176 C120,150 140,110 162,108 C180,106 192,128 202,150 L220,151 C230,130 242,106 257,107 C274,109 290,150 298,176 C320,198 336,225 334,256 C332,282 315,298 296,306 C305,330 315,370 310,400 C306,425 290,442 266,442 C246,442 236,428 222,426 L205,426 C192,428 182,442 162,442 C140,442 124,430 122,410 C116,380 110,340 116,312 C90,300 66,278 64,250 C62,220 84,192 108,176 Z"/></clipPath>
  </defs>
  <g id="all" fill="none" stroke="#3b4268" stroke-width="11" stroke-linecap="round" stroke-linejoin="round">
    <g id="tail">
      <ellipse cx="342" cy="300" rx="72" ry="100" fill="#a3e2d4"/>
      <path d="M340,292 C352,300 354,322 344,334" stroke-width="9"/>
    </g>
    <g id="bodyG">
      <use href="#silPath" fill="#f6f4ee" stroke="none"/>
      <g clip-path="url(#sil)" stroke="none">
        <rect x="40" y="90" width="320" height="105" fill="url(#tint)"/>
        <path d="M110,390 C160,370 260,372 320,392 L320,450 L110,450Z" fill="#dff3ee"/>
      </g>
      <use href="#silPath"/>
    </g>
    <g id="stripes" stroke="#5fcfbd" stroke-width="7">
      <path d="M184,180 L186,197"/><path d="M211,178 L211,198"/><path d="M237,180 L236,197"/>
    </g>
    <g id="face">
      <g id="eyesOpen" fill="#3b4268" stroke="none"><circle cx="176" cy="246" r="9"/><circle cx="247" cy="246" r="9"/></g>
      <g id="eyesBlink" stroke-width="6" style="display:none"><path d="M167,247 L185,247"/><path d="M238,247 L256,247"/></g>
      <g id="eyesHappy" stroke-width="6" style="display:none"><path d="M166,250 C170,240 182,240 186,250"/><path d="M237,250 C241,240 253,240 257,250"/></g>
      <path id="mouthDash" d="M208,254 L218,254" stroke-width="7"/>
      <path id="mouthSmile" d="M204,251 C208,259 218,259 222,251" stroke-width="5" style="display:none"/>
      <ellipse id="mouthO" cx="213" cy="256" rx="5" ry="6" fill="#f3b48c" stroke-width="4" style="display:none"/>
    </g>
    <g id="bag" transform="rotate(14 108 378)">
      <path d="M70,340 L150,344 C158,345 162,350 160,358 L156,410 C155,418 150,421 142,420 L70,416 C62,415 58,410 59,402 L62,348 C63,342 66,340 70,340Z" fill="#1f8fb8"/>
      <path d="M140,346 L136,418" stroke-width="7"/>
      <path d="M82,395 L122,397" stroke-width="6"/>
      <circle cx="96" cy="373" r="6" fill="#fff" stroke-width="4"/>
    </g>
    <g id="paper">
      <path d="M180,284 L254,284 L278,306 L278,394 C278,398 275,400 271,400 L180,400 C176,400 173,398 173,394 L173,290 C173,286 176,284 180,284Z" fill="#fbfaf6"/>
      <path d="M254,286 L254,306 L276,306" stroke-width="6" fill="#d9efe9"/>
      <path d="M200,312 L240,312 M200,328 L246,328 M200,344 L232,344" stroke-width="6"/>
    </g>
    <g id="pawL"><circle cx="168" cy="358" r="18" fill="#f6f4ee"/></g>
    <g id="armR">
      <g id="pencil" transform="translate(286 352) rotate(-45) scale(1.2)">
        <path d="M-10,-7 L48,-7 L48,7 L-10,7 Z" fill="#1f8fb8"/>
        <path d="M-4,-1 L42,-1" stroke="#8fe0d2" stroke-width="4"/>
        <path d="M48,-7 L60,-7 C64,-7 66,-4 66,0 C66,4 64,7 60,7 L48,7 Z" fill="#f2b48a"/>
        <path d="M-10,-7 L-26,0 L-10,7 Z" fill="#f6dcbc"/>
        <path d="M-20,-3 L-26,0 L-20,3 Z" fill="#3b4268" stroke="none"/>
      </g>
      <g id="acorn">
        <circle cx="342" cy="300" r="6" stroke-width="4" fill="#f6f4ee"/>
        <path d="M342,306 L342,318" stroke-width="4"/>
        <ellipse cx="342" cy="342" rx="14" ry="16" fill="#c8874f" stroke-width="5"/>
        <path d="M325,333 C325,317 359,317 359,333 Z" fill="#7a4a2a" stroke-width="5"/>
      </g>
      <g id="pawR"><circle cx="284" cy="357" r="18" fill="#f6f4ee"/></g>
    </g>
  </g>
</svg>`;

/**
 * 작게 접었을 때 다람쥐 대신 보이는 도토리.
 * 다람쥐가 연필에 달고 있는 도토리 키링(#acorn)을 같은 색과 선으로 크게 그린 것이다.
 * 똑바로 세우면 딱딱해 보여 오른쪽으로 45도 눕혔다.
 */
export const ACORN_SVG = `
<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" class="acorn">
  <g fill="none" stroke="#3b4268" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" transform="rotate(45 50 52)">
    <circle cx="50" cy="9" r="6" fill="#f6f4ee" stroke-width="4"/>
    <path d="M50,15 L50,22" stroke-width="4"/>
    <path d="M25,48 C23,70 32,86 46,92 C48.5,93.2 51.5,93.2 54,92 C68,86 77,70 75,48 Z" fill="#c8874f"/>
    <path d="M35,64 C36,72 40,79 45,83" stroke="#e6b384" stroke-width="4.5"/>
    <path d="M17,50 C14,32 30,21 50,21 C70,21 86,32 83,50 C82.5,54 79.5,56 76,56 L24,56 C20.5,56 17.5,54 17,50 Z" fill="#7a4a2a"/>
    <path d="M40,31 L38.5,39 M50,29.5 L50,38 M60,31 L61.5,39" stroke="#a9744a" stroke-width="3.5"/>
  </g>
</svg>`;
