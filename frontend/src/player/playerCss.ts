/** Les styles que les attributs « style » ne savent pas dire : survol, animations, squelettes. */

export function playerCss(primary: string): string {
  return `
.pl-root{--pl-primary:${primary}}
.pl-root *{box-sizing:border-box;scrollbar-width:none}
.pl-root *::-webkit-scrollbar{display:none}
.pl-input{border:0;background:transparent;outline:none;padding:0;margin:0;font:inherit;letter-spacing:inherit;resize:none}
.pl-input::placeholder{color:var(--pl-ph,#98A2B3);opacity:1}
.pl-field:focus-within{box-shadow:inset 0 0 0 2px var(--pl-primary) !important}
.pl-click{cursor:pointer}
.pl-click:hover{filter:brightness(0.96)}
.pl-press{cursor:pointer}
.pl-click:active,.pl-press:active{filter:brightness(0.9)}
.pl-click:focus-visible{outline:2px solid var(--pl-primary);outline-offset:2px}
.pl-hotspots .pl-click{outline:2px dashed rgba(47,84,235,.55);outline-offset:1px}
.pl-edit,.pl-edit *{cursor:default}
.pl-edit:focus{outline:none}
.pl-edit:focus-visible{outline:2px solid #4B5BEF;outline-offset:-2px}
.pl-edit .pl-input{pointer-events:none}
.pl-loading .pl-text{color:transparent !important;background:#EAECF0;border-radius:6px;animation:pl-pulse 1s ease-in-out infinite}
.pl-loading .pl-text *{color:transparent !important;text-decoration:none !important}
.pl-loading .pl-img{background:#EAECF0 !important;animation:pl-pulse 1s ease-in-out infinite}
@keyframes pl-pulse{50%{opacity:.55}}
@keyframes pl-fade{from{opacity:0}to{opacity:1}}
@keyframes pl-spin{to{transform:rotate(360deg)}}
.pl-spinner{position:absolute;left:50%;top:50%;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;border:2.5px solid rgba(255,255,255,.45);border-top-color:#FFFFFF;box-shadow:0 0 0 1px rgba(16,24,40,.08);animation:pl-spin .8s linear infinite;pointer-events:none}
@keyframes pl-in-left{from{transform:translateX(100%)}to{transform:none}}
@keyframes pl-in-right{from{transform:translateX(-100%)}to{transform:none}}
@keyframes pl-in-up{from{transform:translateY(100%)}to{transform:none}}
@keyframes pl-in-down{from{transform:translateY(-100%)}to{transform:none}}
@keyframes pl-enter{from{transform:translate(var(--pl-x),var(--pl-y))}to{transform:none}}
@keyframes pl-exit{from{transform:none}to{transform:translate(var(--pl-x),var(--pl-y))}}
@media (prefers-reduced-motion: reduce){.pl-anim,.pl-bar{animation:none !important}.pl-leave{display:none}}
`;
}
