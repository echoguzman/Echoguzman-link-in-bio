/* ==========================================================================
   Echo (@echoguzman) — Auto-Scanning Gallery, Lightbox & UI Interactions
   ========================================================================== */

const PREFERRED_AVATAR = "KV101353copy.jpg";

// Optional per-photo focal framing so portrait faces are never awkwardly cropped
const PHOTO_FOCAL_POSITIONS = {
  "KV101353copy.jpg": "36% 24%",
  "IMG_20180106_222639.jpg": "50% 24%",
  "IMG_20200919_224612_331.jpg": "45% 15%",
  "IMG_20211110_073244_775.jpg": "50% 18%",
  "PSX_20211102_231849.jpg": "48% 16%",
  "echo21.jpg": "48% 28%",
  "echo_porch.jpg": "50% 42%",
  "echo_studio.jpg": "70% 24%",
};

// Static fallback list (used only when index.html is opened directly without server.py)
const STATIC_FALLBACK_PHOTOS = [
  "KV101353copy.jpg",
  "IMG_20180106_222639.jpg",
  "IMG_20211110_073244_775.jpg",
  "echo21.jpg",
  "echo_porch.jpg",
  "echo_studio.jpg",
  "PSX_20211102_231849.jpg",
  "IMG_20200919_224612_331.jpg",
];

let galleryPhotos = [];
let activeIndex = -1;
let lastFocusedElement = null;
let touchStartX = 0;

const elements = {
  ambientPhoto: document.getElementById("ambientPhoto"),
  profileAvatar: document.getElementById("profileAvatar"),
  galleryGrid: document.getElementById("galleryGrid"),
  galleryCount: document.getElementById("galleryCount"),
  lightbox: document.getElementById("lightbox"),
  lightboxImage: document.getElementById("lightboxImage"),
  lightboxCounter: document.getElementById("lightboxCounter"),
  lightboxClose: document.getElementById("lightboxClose"),
  lightboxPrev: document.getElementById("lightboxPrev"),
  lightboxNext: document.getElementById("lightboxNext"),
  lightboxStage: document.getElementById("lightboxStage"),
  storePlaceholderBtn: document.getElementById("storePlaceholderBtn"),
  storeModal: document.getElementById("storeModal"),
  storeModalClose: document.getElementById("storeModalClose"),
  year: document.getElementById("year"),
};

function setCopyrightYear() {
  if (elements.year) {
    elements.year.textContent = String(new Date().getFullYear());
  }
}

function formatPhotoAlt(filename, index) {
  const clean = filename
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim();
  return clean ? `Echo photo ${index + 1} (${clean})` : `Echo photo ${index + 1}`;
}

function buildStaticPhotoEntries() {
  return STATIC_FALLBACK_PHOTOS.map((filename) => {
    const encoded = encodeURIComponent(filename);
    const stem = filename.replace(/\.[^.]+$/, "");
    return {
      name: filename,
      thumb: `assets/thumbs/${encodeURIComponent(stem)}.webp`,
      fallbackSrc: `../Profile photos/${encoded}`,
      full: `../Profile photos/${encoded}`,
      avatar: `assets/thumbs/avatar.webp`,
    };
  });
}

async function fetchPhotos() {
  // Primary path: live auto-scan endpoint from server.py
  if (window.location.protocol !== "file:") {
    try {
      const response = await fetch("/api/photos", { cache: "no-store" });
      if (response.ok) {
        const data = await response.json();
        if (Array.isArray(data.photos)) {
          return {
            avatar: data.avatar || null,
            photos: data.photos,
          };
        }
      }
    } catch {
      // Fall through to static manifest / fallback list
    }

    try {
      const manifestRes = await fetch("photos.json", { cache: "no-store" });
      if (manifestRes.ok) {
        const manifest = await manifestRes.json();
        if (Array.isArray(manifest.photos)) {
          return {
            avatar: manifest.avatar || null,
            photos: manifest.photos,
          };
        }
      }
    } catch {
      // Fall through to built-in static fallback
    }
  }

  return {
    avatar: {
      name: PREFERRED_AVATAR,
      thumb: "assets/thumbs/avatar.webp",
      fallbackSrc: `../Profile photos/${encodeURIComponent(PREFERRED_AVATAR)}`,
    },
    photos: buildStaticPhotoEntries(),
  };
}

function applyProfileAndBackdrop(avatarEntry, photos) {
  const chosen =
    avatarEntry ||
    photos.find((item) => item.name === PREFERRED_AVATAR) ||
    photos[0];

  if (!chosen) return;

  const avatarSrc = chosen.avatar || chosen.thumb || chosen.full;
  const focalPosition = PHOTO_FOCAL_POSITIONS[chosen.name] || "50% 25%";

  if (elements.profileAvatar) {
    elements.profileAvatar.style.objectPosition = focalPosition;
    elements.profileAvatar.onerror = () => {
      if (chosen.fallbackSrc && elements.profileAvatar.src !== chosen.fallbackSrc) {
        elements.profileAvatar.src = chosen.fallbackSrc;
      }
    };
    elements.profileAvatar.src = avatarSrc;
  }

  if (elements.ambientPhoto) {
    elements.ambientPhoto.style.backgroundImage = `url("${avatarSrc}")`;
  }
}

function renderGallery(photos) {
  galleryPhotos = photos;
  elements.galleryGrid.innerHTML = "";

  if (!photos.length) {
    elements.galleryCount.textContent = "0 photos";
    const empty = document.createElement("div");
    empty.className = "gallery-empty";
    empty.textContent = 'Add .jpg, .png, or .webp images to your "Profile photos" folder to display them here.';
    elements.galleryGrid.appendChild(empty);
    return;
  }

  elements.galleryCount.textContent = `${photos.length} ${photos.length === 1 ? "photo" : "photos"}`;

  const fragment = document.createDocumentFragment();

  photos.forEach((photo, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "gallery-item";
    button.setAttribute("role", "listitem");
    button.setAttribute("aria-label", `View photo ${index + 1} of ${photos.length}`);

    const img = document.createElement("img");
    img.src = photo.thumb || photo.full;
    img.alt = formatPhotoAlt(photo.name, index);
    img.loading = "lazy";
    img.decoding = "async";
    img.style.objectPosition = PHOTO_FOCAL_POSITIONS[photo.name] || "50% 22%";

    img.addEventListener("load", () => img.classList.add("is-loaded"));
    img.addEventListener("error", () => {
      if (photo.fallbackSrc && !img.dataset.fellBack) {
        img.dataset.fellBack = "1";
        img.src = photo.fallbackSrc;
      } else {
        img.classList.add("is-loaded");
      }
    });

    if (img.complete && img.naturalWidth > 0) {
      img.classList.add("is-loaded");
    }

    button.addEventListener("click", () => openLightbox(index));
    button.appendChild(img);
    fragment.appendChild(button);
  });

  elements.galleryGrid.appendChild(fragment);
}

/* --------------------------------------------------------------------------
   Lightbox Controls
   -------------------------------------------------------------------------- */
function updateLightboxContent() {
  const photo = galleryPhotos[activeIndex];
  if (!photo) return;

  elements.lightboxCounter.textContent = `${activeIndex + 1} / ${galleryPhotos.length}`;
  elements.lightboxImage.alt = formatPhotoAlt(photo.name, activeIndex);
  elements.lightboxImage.onerror = () => {
    if (photo.fallbackSrc && !elements.lightboxImage.dataset.fellBack) {
      elements.lightboxImage.dataset.fellBack = "1";
      elements.lightboxImage.src = photo.fallbackSrc;
    }
  };
  delete elements.lightboxImage.dataset.fellBack;
  elements.lightboxImage.src = photo.lightbox || photo.full || photo.thumb;

  const hasMultiple = galleryPhotos.length > 1;
  elements.lightboxPrev.hidden = !hasMultiple;
  elements.lightboxNext.hidden = !hasMultiple;

  // Preload neighbor images for instant navigation
  if (hasMultiple) {
    const nextPhoto = galleryPhotos[(activeIndex + 1) % galleryPhotos.length];
    const prevPhoto = galleryPhotos[(activeIndex - 1 + galleryPhotos.length) % galleryPhotos.length];
    [nextPhoto, prevPhoto].forEach((neighbor) => {
      if (neighbor) {
        const preloader = new Image();
        preloader.src = neighbor.lightbox || neighbor.full || neighbor.thumb;
      }
    });
  }
}

function openLightbox(index) {
  if (!galleryPhotos.length) return;
  lastFocusedElement = document.activeElement;
  activeIndex = index;
  updateLightboxContent();
  elements.lightbox.hidden = false;
  document.body.classList.add("modal-open");
  elements.lightboxClose.focus();
}

function closeLightbox() {
  if (elements.lightbox.hidden) return;
  elements.lightbox.hidden = true;
  document.body.classList.remove("modal-open");
  if (lastFocusedElement && typeof lastFocusedElement.focus === "function") {
    lastFocusedElement.focus();
  }
}

function stepLightbox(delta) {
  if (!galleryPhotos.length) return;
  activeIndex = (activeIndex + delta + galleryPhotos.length) % galleryPhotos.length;
  updateLightboxContent();
}

function bindLightboxEvents() {
  elements.lightboxClose.addEventListener("click", closeLightbox);
  elements.lightboxPrev.addEventListener("click", () => stepLightbox(-1));
  elements.lightboxNext.addEventListener("click", () => stepLightbox(1));

  elements.lightbox.addEventListener("click", (event) => {
    if (event.target === elements.lightbox || event.target === elements.lightboxStage) {
      closeLightbox();
    }
  });

  elements.lightboxStage.addEventListener(
    "touchstart",
    (event) => {
      if (event.touches.length === 1) {
        touchStartX = event.touches[0].clientX;
      }
    },
    { passive: true }
  );

  elements.lightboxStage.addEventListener(
    "touchend",
    (event) => {
      if (!event.changedTouches.length) return;
      const deltaX = event.changedTouches[0].clientX - touchStartX;
      if (Math.abs(deltaX) > 48) {
        stepLightbox(deltaX < 0 ? 1 : -1);
      }
    },
    { passive: true }
  );
}

/* --------------------------------------------------------------------------
   Store Coming Soon Modal
   -------------------------------------------------------------------------- */
function openStoreModal() {
  lastFocusedElement = document.activeElement;
  elements.storeModal.hidden = false;
  document.body.classList.add("modal-open");
  elements.storeModalClose.focus();
}

function closeStoreModal() {
  if (elements.storeModal.hidden) return;
  elements.storeModal.hidden = true;
  document.body.classList.remove("modal-open");
  if (lastFocusedElement && typeof lastFocusedElement.focus === "function") {
    lastFocusedElement.focus();
  }
}

function bindStoreModalEvents() {
  if (!elements.storePlaceholderBtn || !elements.storeModal) return;
  elements.storePlaceholderBtn.addEventListener("click", openStoreModal);
  elements.storeModalClose.addEventListener("click", closeStoreModal);
  elements.storeModal.addEventListener("click", (event) => {
    if (event.target === elements.storeModal) {
      closeStoreModal();
    }
  });
}

function bindKeyboardShortcuts() {
  document.addEventListener("keydown", (event) => {
    if (!elements.lightbox.hidden) {
      if (event.key === "Escape") closeLightbox();
      if (event.key === "ArrowRight") stepLightbox(1);
      if (event.key === "ArrowLeft") stepLightbox(-1);
    } else if (!elements.storeModal.hidden && event.key === "Escape") {
      closeStoreModal();
    }
  });
}

async function init() {
  setCopyrightYear();
  bindLightboxEvents();
  bindStoreModalEvents();
  bindKeyboardShortcuts();

  const { avatar, photos } = await fetchPhotos();
  applyProfileAndBackdrop(avatar, photos);
  renderGallery(photos);
}

document.addEventListener("DOMContentLoaded", init);
