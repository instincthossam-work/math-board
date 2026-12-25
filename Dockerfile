FROM nginx:alpine
COPY index.html styles.css app.js handwriting.js features.js calculator.js calculator-extended.js calculator-exact.js studio.css studio.js /usr/share/nginx/html/
COPY vendor/ /usr/share/nginx/html/vendor/
EXPOSE 80
