(() => {
  function updateCameraRatio({ target: video }) {
    if (video.id !== 'arjs-video' || !video.videoWidth || !video.videoHeight) return;
    document.documentElement.style.setProperty('--camera-ratio', video.videoWidth / video.videoHeight);
    document.querySelector('a-scene')?.resize?.();
  }
  document.addEventListener('loadedmetadata', updateCameraRatio, true);
  document.addEventListener('resize', updateCameraRatio, true);
})();
