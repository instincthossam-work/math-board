FROM nginx:alpine
COPY index.html styles.css app.js handwriting.js features.js /usr/share/nginx/html/
EXPOSE 80
