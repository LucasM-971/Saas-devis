from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.main import docs_urls

DOC_PATHS = ("/docs", "/redoc", "/openapi.json")


def test_documentation_disponible_en_dev(client):
    for path in DOC_PATHS:
        assert client.get(path).status_code == 200, path


def test_documentation_fermee_en_prod():
    prod = TestClient(FastAPI(**docs_urls("prod")))
    for path in DOC_PATHS:
        assert prod.get(path).status_code == 404, path
