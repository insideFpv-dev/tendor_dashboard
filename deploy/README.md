# Automatic deploy to the office PC

Every push to `main` on GitHub updates the Tender Dashboard on the office PC (`~/tender-system`),
even when nobody is at the PC. It works like this:

1. Someone pushes to `main` (or presses **Run workflow** under Actions → Deploy to office PC).
2. GitHub hands the job to the **self-hosted runner** on the office PC. The runner connects out
   to GitHub, so no ports are opened on the PC or the router.
3. `deploy/deploy.sh` brings in the new code, installs packages if they changed, applies database
   migrations (`prisma migrate deploy`), runs the seed, builds both apps and restarts them.
4. If the build fails or the app doesn't come up, it goes back to the version that was running
   and the Actions run turns red. GitHub emails the person who pushed.

Log on the PC: `~/tender-deploy.log`. App logs: `journalctl -u tender-backend -u tender-frontend -f`.

## Rules for whoever pushes to main

- **Database changes:** create the migration with `npx prisma migrate dev --name <what>` on your
  own machine and commit the `backend/prisma/migrations/...` folder. The PC only applies committed
  migrations; it never creates them.
- **Never commit `.env`** or keys. The PC keeps its own `backend/.env` and `frontend/.env.local`.
- Don't make changes directly on the PC: the deploy refuses to run if the PC has uncommitted or
  unpushed changes, so nothing is overwritten.

## Security

The runner runs as the PC's user. Anyone who can push to `main` can change the workflow or this
script, so they can run commands on the PC as that user. Give write access only to people you trust.
