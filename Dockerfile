FROM eclipse-temurin:25-jdk
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY target/meteo_data.jar /app

CMD ["java", "-jar", "meteo_data.jar"]
