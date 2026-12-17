import css from "./scenes.css?inline";

// Render only the example's own controls and bundled images. The Studio shell,
// chat, and settings are never cloned or used as an image source.
const images = new Map<string, Promise<string>>();
function embed(src: string) {
    if (!/^\/scenes\/(?:[0-9]+\.jpg|harbour\.webp)$/.test(src)) throw Error("Unexpected image");
    let pending = images.get(src);
    if (!pending) {
        pending = fetch(src)
            .then(async (response) => {
                if (!response.ok) throw Error("Missing scene asset");
                const blob = await response.blob();
                return new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result));
                    reader.onerror = reject;
                    reader.readAsDataURL(blob);
                });
            })
            .catch((error) => {
                images.delete(src);
                throw error;
            });
        images.set(src, pending);
    }
    return pending;
}
export async function captureScene(root: HTMLElement) {
    const clone = root.cloneNode(true) as HTMLElement;
    const style = document.createElement("style");
    style.textContent = `
      *{box-sizing:border-box;margin:0;padding:0;border:0 solid}
      button,input{appearance:none;background:transparent;text-align:inherit}
      img,svg{display:block;max-width:100%}
      small{font-size:80%}
      ${css}
      .od-list,.od-desk{overflow:hidden}
    `;
    clone.prepend(style);
    const fields = root.querySelectorAll("input");
    clone.querySelectorAll("input").forEach((input, i) => {
        input.setAttribute("value", fields[i]!.value);
    });
    const scroller = root.querySelector<HTMLElement>("[data-scroll]");
    if (scroller?.scrollTop) {
        const content = clone.querySelector<HTMLElement>("[data-scroll]")!;
        for (const child of content.children)
            (child as HTMLElement).style.translate = "0 -" + scroller.scrollTop + "px";
    }
    await Promise.all(
        Array.from(clone.querySelectorAll("img"), async (img) => {
            img.src = await embed(img.getAttribute("src")!);
        }),
    );
    const markup = new XMLSerializer().serializeToString(clone);
    const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><foreignObject width="960" height="540">' +
        markup +
        "</foreignObject></svg>";
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await image.decode();
    return image;
}
