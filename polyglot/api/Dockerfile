FROM composer:2 AS composer
FROM php:8.3-cli
RUN apt-get update && apt-get install -y --no-install-recommends libpq-dev libonig-dev libxml2-dev unzip && docker-php-ext-install pdo_pgsql mbstring dom && rm -rf /var/lib/apt/lists/*
COPY --from=composer /usr/bin/composer /usr/bin/composer
WORKDIR /app
COPY composer.json .
RUN composer install --no-interaction --no-dev --prefer-dist
COPY . .
RUN mkdir -p bootstrap/cache storage/framework/{cache,sessions,views} storage/logs && mkdir -p storage/framework/cache storage/framework/sessions storage/framework/views
EXPOSE 8080
CMD ["php","-d","upload_max_filesize=2M","-d","post_max_size=8M","-S","0.0.0.0:8080","-t","public","public/index.php"]
