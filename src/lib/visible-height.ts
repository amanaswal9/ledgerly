// Tells the stylesheet how much of the window can really be seen.
//
// A phone's keyboard covers the page without making it shorter, so units such
// as dvh are too tall while it is open. Two CSS variables fill the gap:
//   --visible-height   height of the part that is not covered
//   --keyboard-height  how much is covered at the bottom
export function trackVisibleHeight() {
  const viewport = window.visualViewport;
  if (!viewport) {
    return;
  }

  const update = () => {
    // Pinch zooming changes the same numbers, and is not a keyboard.
    if (viewport.scale !== 1) {
      return;
    }
    const covered = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    const style = document.documentElement.style;
    style.setProperty("--visible-height", `${Math.round(viewport.height)}px`);
    style.setProperty("--keyboard-height", `${Math.round(covered)}px`);
  };

  update();
  viewport.addEventListener("scroll", update);
  viewport.addEventListener("resize", () => {
    update();
    // The form just changed height, so bring the box being typed in back.
    const field = document.activeElement;
    if (field instanceof HTMLElement && field.closest("dialog")) {
      field.scrollIntoView({ block: "nearest" });
    }
  });
}
