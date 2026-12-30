// A field is left as soon as the mouse button goes down. A message shown at that moment moves the
// screen, and the button being pressed is no longer under the pointer when it comes up: its click is
// lost. What a field says when it is left therefore waits for the end of the press.

/** Time for the click that follows a press, or for the news of a press inside a frame. */
const DELAY = 50;

let pressing = false;
let ending: ReturnType<typeof setTimeout> | undefined;
let waiting: (() => void)[] = [];

export function pressStart(): void {
  clearTimeout(ending);
  pressing = true;
}

export function pressEnd(): void {
  clearTimeout(ending);
  ending = setTimeout(() => {
    pressing = false;
    const ready = waiting;
    waiting = [];
    for (const run of ready) run();
  }, DELAY);
}

/** Runs once nothing is pressed: right away with the keyboard, after the click with the mouse. */
export function afterPress(run: () => void): void {
  setTimeout(() => {
    if (pressing) waiting.push(run);
    else run();
  }, DELAY);
}

if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", pressStart, true);
  // A drag or a context menu keeps the end of the press for itself.
  for (const end of ["pointerup", "pointercancel", "contextmenu"]) window.addEventListener(end, pressEnd, true);
}
