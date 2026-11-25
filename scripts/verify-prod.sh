#!/bin/sh
set -eu
set -a
. ./.env.production
set +a

URL="postgresql://$PROD_POSTGRES_USER:$PROD_POSTGRES_PASSWORD@127.0.0.1:5441/$PROD_POSTGRES_DB"

echo "--- conteos y balanza ---"
PGPASSWORD="$PROD_POSTGRES_PASSWORD" psql -h 127.0.0.1 -p 5441 -U "$PROD_POSTGRES_USER" -d "$PROD_POSTGRES_DB" -P pager=off -c \
  "SELECT (SELECT count(*) FROM \"Actor\") AS actors, (SELECT count(*) FROM \"Sale\") AS sales, (SELECT count(*) FROM \"WasteRecord\") AS wastes, (SELECT count(*) FROM \"JournalLine\") AS lines, SUM(debit)-SUM(credit) AS balance_diff FROM \"JournalLine\";"
echo "--- salud HTTP ---"
curl -fsS http://127.0.0.1:8788/api/ready
echo
