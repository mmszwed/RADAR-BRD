FROM python:3.12-slim
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ .
COPY prototypes/reguly /app/prototypes/reguly
COPY prototypes/dane_miejskie/osm/drogi_rowerowe.geojson prototypes/dane_miejskie/osm/torowiska_tramwajowe.geojson /app/prototypes/dane_miejskie/osm/
COPY contracts /app/contracts
COPY config /app/config
COPY data/synthetic /app/data/synthetic
CMD ["uvicorn","app.main:app","--host","0.0.0.0","--port","8000","--no-access-log"]
