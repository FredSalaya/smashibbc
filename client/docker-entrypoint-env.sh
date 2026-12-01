#!/bin/sh
cat <<EOF > /usr/share/nginx/html/env.js
window.__ENV__ = {
  VITE_SIGNALING_URL: "${VITE_SIGNALING_URL:-}"
};
EOF
