FROM python:3.12-slim
WORKDIR /app
COPY backend/requirements.txt ./
RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core && rm -rf /var/lib/apt/lists/* && pip install --no-cache-dir -r requirements.txt
COPY backend/ .
COPY prototypes/reguly /app/prototypes/reguly
COPY prototypes/dane_miejskie/osm/drogi_rowerowe.geojson prototypes/dane_miejskie/osm/torowiska_tramwajowe.geojson /app/prototypes/dane_miejskie/osm/
COPY contracts /app/contracts
COPY config /app/config
COPY data/synthetic /app/data/synthetic
COPY data/public/smart_city /app/data/public/smart_city
COPY data/public/osm_poznan /app/data/public/osm_poznan
COPY data/public/poznan_opendata /app/data/public/poznan_opendata
CMD ["uvicorn","app.main:app","--host","0.0.0.0","--port","8000","--no-access-log"]
