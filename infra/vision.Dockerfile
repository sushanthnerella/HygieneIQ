FROM python:3.12-slim
WORKDIR /srv
COPY services/vision/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY services/vision .
EXPOSE 8100
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8100"]
