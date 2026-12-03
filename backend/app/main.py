import tomllib
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path

import sentry_sdk
from fastapi import FastAPI, Request
from fastapi.openapi.docs import get_redoc_html, get_swagger_ui_html
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.routing import APIRoute
from starlette.middleware.cors import CORSMiddleware

from app.api.main import api_router
from app.core.api_errors import install_error_handlers
from app.core.browser_auth import CSRF_HEADER_NAME, BrowserSessionSecurityMiddleware
from app.core.config import settings
from app.core.request_limits import RequestLimitsMiddleware


def custom_generate_unique_id(route: APIRoute) -> str:
    return f"{route.tags[0]}-{route.name}"


def get_app_version() -> str:
    try:
        return version("app")
    except PackageNotFoundError:
        # Vercel can run the source tree without installing the app distribution.
        project_file = Path(__file__).resolve().parents[1] / "pyproject.toml"
        with project_file.open("rb") as source:
            project_version = tomllib.load(source)["project"]["version"]
        assert isinstance(project_version, str)
        return project_version


# Demo is a public deployed environment, so it reports errors like staging and
# production whenever a dedicated SENTRY_DSN is configured. Local stays silent.
if settings.SENTRY_DSN and settings.ENVIRONMENT != "local":
    sentry_sdk.init(
        dsn=str(settings.SENTRY_DSN),
        traces_sample_rate=1.0,
        # Sentry 3 collects request data and user information by default.
        data_collection={
            "user_info": False,
            "http_bodies": [],
            "http_headers": {"request": {"mode": "off"}},
            "cookies": {"mode": "off"},
            "url_query_params": {"mode": "off"},
            "stack_frame_variables": False,
            "database_query_data": False,
            "queues": False,
            "graphql": {"document": False, "variables": False},
            "gen_ai": {"inputs": False, "outputs": False},
            "mcp": {"inputs": False, "outputs": False},
        },
    )

app = FastAPI(
    title=settings.PROJECT_NAME,
    description="API for Oblidog.",
    version=get_app_version(),
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    docs_url=None,
    redoc_url=None,
    generate_unique_id_function=custom_generate_unique_id,
)


install_error_handlers(app)


def docs_favicon(_request: Request) -> FileResponse:
    return FileResponse(
        Path(__file__).parent / "assets" / "oblidog-icon.svg",
        media_type="image/svg+xml",
    )


def swagger_ui(_request: Request) -> HTMLResponse:
    return get_swagger_ui_html(
        openapi_url=f"{settings.API_V1_STR}/openapi.json",
        title=f"{app.title} - Swagger UI",
        swagger_favicon_url="/docs/favicon.svg",
    )


def redoc(_request: Request) -> HTMLResponse:
    return get_redoc_html(
        openapi_url=f"{settings.API_V1_STR}/openapi.json",
        title=f"{app.title} - ReDoc",
        redoc_favicon_url="/docs/favicon.svg",
    )


app.add_route("/docs/favicon.svg", docs_favicon)
app.add_route("/docs", swagger_ui)
app.add_route("/redoc", redoc)


app.add_middleware(BrowserSessionSecurityMiddleware)
app.add_middleware(RequestLimitsMiddleware)

# Set all CORS enabled origins
if settings.all_cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.all_cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Accept",
            "Authorization",
            "Content-Type",
            CSRF_HEADER_NAME,
        ],
        expose_headers=[CSRF_HEADER_NAME],
    )

app.include_router(api_router, prefix=settings.API_V1_STR)
