// brendan.js - Bottom Patrol Pets (Optimized)
document.addEventListener('DOMContentLoaded', () => {
  // Mặc định tắt thú cưng để tối ưu hiệu năng tối đa
  const showSprites = localStorage.getItem('kaito_show_sprites') === 'true';
  if (!showSprites) return;

  // Giới hạn 1 thú cưng duy nhất để không gây lag
  const numPets = 1;

  const config = {
    className: 'brendan-pet',
    x: 10,
    speed: 0.8,
    dir: 'right',
    cls: { left: 'walk-left', right: 'walk-right', down: 'walk-down', up: 'walk-up' },
    width: 70,
    height: 70,
    scale: 1.0
  };

  const el = document.createElement('div');
  el.classList.add(config.className);
  el.style.cursor = 'grab';
  el.style.transformOrigin = 'bottom center';
  el.style.willChange = 'transform';
  document.body.appendChild(el);

  // Tính sẵn floorY một lần duy nhất, tránh Layout Thrashing trong loop
  let floorY = window.innerHeight - config.height;
  let windowWidth = window.innerWidth;
  
  function updateDimensions() {
    windowWidth = window.innerWidth;
    const nav = document.querySelector('.tabs-nav');
    if (nav && nav.offsetHeight > 0) {
      floorY = window.innerHeight - nav.offsetHeight - config.height + 15;
    } else {
      floorY = window.innerHeight - config.height;
    }
  }
  updateDimensions();
  window.addEventListener('resize', updateDimensions, { passive: true });

  const petData = {
    el: el,
    x: config.x,
    y: floorY,
    speed: config.speed,
    dir: config.dir,
    cls: config.cls,
    width: config.width,
    height: config.height,
    scale: config.scale,
    isDragging: false,
    dragX: 0,
    dragY: 0,
    dragOffsetX: 0,
    dragOffsetY: 0
  };

  function startDrag(e) {
    if (e.cancelable) e.preventDefault();
    petData.isDragging = true;
    petData.el.style.transition = 'none';
    petData.el.style.cursor = 'grabbing';

    const clientX = e.type.includes('mouse') ? e.clientX : e.touches[0].clientX;
    const clientY = e.type.includes('mouse') ? e.clientY : e.touches[0].clientY;

    const rect = petData.el.getBoundingClientRect();
    petData.dragOffsetX = clientX - rect.left;
    petData.dragOffsetY = clientY - rect.top;

    function onMove(e) {
      if (e.cancelable) e.preventDefault();
      const cx = e.type.includes('mouse') ? e.clientX : e.touches[0].clientX;
      const cy = e.type.includes('mouse') ? e.clientY : e.touches[0].clientY;
      petData.dragX = cx - petData.dragOffsetX;
      petData.dragY = cy - petData.dragOffsetY;
      petData.el.style.transform = `translate3d(${petData.dragX}px, ${petData.dragY}px, 0) scale(${petData.scale})`;
    }

    function onEnd() {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onEnd);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);

      petData.isDragging = false;
      petData.el.style.cursor = 'grab';
      petData.x = petData.dragX;
      petData.y = floorY;
    }

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onEnd);
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd);
  }

  petData.el.addEventListener('mousedown', startDrag);
  petData.el.addEventListener('touchstart', startDrag, { passive: false });

  let lastDir = '';
  function updatePet() {
    if (petData.isDragging) return;

    const W = windowWidth - petData.width;
    if (petData.dir === 'left') petData.x -= petData.speed;
    if (petData.dir === 'right') petData.x += petData.speed;

    if (petData.dir === 'right' && petData.x >= W) {
      petData.x = W;
      petData.dir = 'left';
    } else if (petData.dir === 'left' && petData.x <= 0) {
      petData.x = 0;
      petData.dir = 'right';
    }

    if (lastDir !== petData.dir) {
      petData.el.classList.remove(petData.cls.left, petData.cls.right, 'walk-up', 'walk-down');
      if (petData.cls[petData.dir]) {
        petData.el.classList.add(petData.cls[petData.dir]);
      }
      lastDir = petData.dir;
    }

    petData.el.style.transform = `translate3d(${petData.x}px, ${floorY}px, 0) scale(${petData.scale})`;
  }

  function loop() {
    updatePet();
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
});
