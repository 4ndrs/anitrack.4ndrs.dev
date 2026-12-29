const preview = document.querySelector('.preview');
const image = preview.querySelector('img');
const caption = document.querySelector('figcaption [aria-live]');
const steps = document.querySelector('.steps');
const [previous, next] = steps.querySelectorAll('button');

// Keep ordinary image links until the in-page controls are available.
const slides = Array.from(document.querySelectorAll('.thumbnails a'), (link, index) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.append(...link.childNodes);
  button.addEventListener('click', () => select(index));
  link.replaceWith(button);
  return {
    button,
    src: link.href,
    alt: link.dataset.alt || image.alt,
    caption: link.dataset.caption,
  };
});

let current = 0;
function select(index) {
  current = (index + slides.length) % slides.length;
  const slide = slides[current];
  slides.forEach(({ button }, i) => button.setAttribute('aria-pressed', i === current));
  preview.href = slide.src;
  image.src = slide.src;
  image.alt = slide.alt;
  const count = String(slides.length).padStart(2, '0');
  caption.textContent = String(current + 1).padStart(2, '0') + ' / ' + count + ' · ' + slide.caption;
}

previous.addEventListener('click', () => select(current - 1));
next.addEventListener('click', () => select(current + 1));
select(0);
steps.hidden = false;

const dialog = document.querySelector('dialog');
if (dialog.showModal) {
  preview.setAttribute('aria-haspopup', 'dialog');
  const enlarged = new Image();
  dialog.append(enlarged);
  preview.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    enlarged.src = image.src;
    enlarged.alt = image.alt;
    dialog.querySelector('a').href = preview.href;
    dialog.showModal();
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
}
