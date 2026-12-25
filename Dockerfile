FROM nginx:alpine
COPY index.html styles.css app.js handwriting.js /usr/share/nginx/html/
EXPOSE 80
