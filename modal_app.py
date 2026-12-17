import os
import subprocess
import modal

app = modal.App("prepdeck")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install(
        "curl",
        "ca-certificates",
        "gnupg",
        "g++",
        "sqlite3",
        "default-jdk-headless",
    )
    .run_commands(
        "curl -fsSL https://deb.nodesource.com/setup_20.x | bash -",
        "apt-get install -y nodejs",
        "rm -rf /var/lib/apt/lists/*",
    )
    .add_local_file("package.json", "/app/package.json", copy=True)
    .add_local_file("package-lock.json", "/app/package-lock.json", copy=True)
    .add_local_dir(
        "server",
        "/app/server",
        copy=True,
        ignore=["node_modules", ".env", "dist", "tests"],
    )
    .add_local_dir(
        "client",
        "/app/client",
        copy=True,
        ignore=["node_modules", "dist"],
    )
    .run_commands("cd /app && npm ci && npm run build -w client")
)

secret = modal.Secret.from_name("prepdeck-secrets")


@app.function(
    image=image,
    secrets=[secret],
    cpu=1.0,
    memory=1024,
    scaledown_window=300,
    timeout=3600,
)
@modal.concurrent(max_inputs=50)
@modal.web_server(5050, startup_timeout=60)
def web():
    env = {
        **os.environ,
        "NODE_ENV": "production",
        "PORT": "5050",
    }
    subprocess.Popen(["npx", "tsx", "src/index.ts"], cwd="/app/server", env=env)


@app.function(
    image=image,
    secrets=[secret],
    schedule=modal.Cron("0,30 * * * *"),
    timeout=120,
)
def daily_email_digest():
    """Runs every 30 min in the cloud; sends today's briefing once at the user's configured Settings time."""
    env = {
        **os.environ,
        "NODE_ENV": "production",
    }
    subprocess.run(
        ["npx", "tsx", "src/scripts/sendDigest.ts"],
        cwd="/app/server",
        env=env,
        check=True,
    )
