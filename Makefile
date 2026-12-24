push:
	@make test
	@make lint
	@make format
	@git add -A
	@curl -s http://commit.jaw.dev/ | sh -s -- --no-verify
	@git push --no-verify

fix-git:
	@git rm -r --cached . -f
	@git add .
	@git commit -m "Untrack files in .gitignore"

test:
	@npm run test

format:
	@npm run format

lint:
	@npm run lint

db-migrate:
	@npm run db:migrate:latest

db-rollback:
	@npm run db:migrate:rollback

db-reset:
	make db-rollback
	make db-migrate

up:
	@npm run dev

clean:
	@docker ps -a --filter "ancestor=calendar" -q | xargs -r docker rm -f
	@docker rmi calendar 2>/dev/null || true

kill-eighty:
	kill -9 $(sudo lsof -t -i :80)

kill-three-thousand:
	kill -9 $(sudo lsof -t -i :3000)
