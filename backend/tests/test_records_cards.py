"""Tests for account-isolated diary records, 100-record limit, card unlocks, and 2-step card deletion."""

import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from backend.app.core.config import reset_settings_cache
from backend.app.db.session import reset_db_engine
from backend.app.main import app
from backend.tests.asgi_helper import AsgiTestSession


class RecordsAndCardsTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmpdir.name) / "records_cards.db"
        self.prev_db_url = os.environ.get("DATABASE_URL")
        os.environ["DATABASE_URL"] = f"sqlite:///{self.db_path.as_posix()}"
        reset_settings_cache()
        reset_db_engine()

        self.predictor_patch = patch("backend.app.main.create_predictor")
        self.predictor_cls = self.predictor_patch.start()
        self.addCleanup(self.predictor_patch.stop)
        self.mock_predictor = MagicMock()
        self.mock_predictor.model_version = "test-9class-v1"
        self.mock_predictor.predict_record.return_value = {
            "model_version": "test-9class-v1",
            "truncated": False,
            "probabilities": {
                "pos_1": 0.72,
                "pos_2": 0.04,
                "pos_3": 0.04,
                "neg_1": 0.04,
                "neg_2": 0.04,
                "neg_3": 0.03,
                "neu_1": 0.03,
                "neu_2": 0.03,
                "neu_3": 0.03,
            },
        }
        self.predictor_cls.return_value = self.mock_predictor

        await self.enterAsyncContext(app.router.lifespan_context(app))
        self.client = AsgiTestSession(app)
        self.user_a_headers = await self._register("usera", "usera@example.com")
        self.user_b_headers = await self._register("userb", "userb@example.com")

    async def asyncTearDown(self) -> None:
        reset_db_engine()
        if self.prev_db_url is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = self.prev_db_url
        reset_settings_cache()
        self.tmpdir.cleanup()

    async def _register(self, login_id: str, email: str) -> dict[str, str]:
        policies = (await self.client.request("GET", "/api/auth/consent-policies")).json()
        consents = [{"code": p["code"], "version": p["version"], "agreed": True} for p in policies]
        resp = await self.client.request(
            "POST",
            "/api/auth/register",
            json_body={
                "login_id": login_id,
                "email": email,
                "password": "Password123!",
                "consents": consents,
            },
        )
        self.assertEqual(resp.status_code, 201)
        return {"Authorization": f"Bearer {resp.json()['access_token']}"}

    async def test_account_isolation_and_record_analysis_card_lifecycle(self) -> None:
        create = await self.client.request(
            "POST",
            "/api/records",
            headers=self.user_a_headers,
            json_body={
                "record_id": "rec-a-1",
                "text": "햇살이 따뜻해서 기분이 아주 좋았다.",
                "record_date": "2026-11-17",
            },
        )
        self.assertEqual(create.status_code, 201)
        self.assertEqual(create.json()["analysis"]["status"], "pending")

        # User B cannot see or mutate User A's record
        list_b = await self.client.request("GET", "/api/records", headers=self.user_b_headers)
        self.assertEqual(list_b.status_code, 200)
        self.assertEqual(list_b.json()["total_count"], 0)
        del_b = await self.client.request(
            "DELETE",
            "/api/records/rec-a-1?confirm_card_deletion=true",
            headers=self.user_b_headers,
        )
        self.assertEqual(del_b.status_code, 404)

        # Analyze User A's record -> unlocks pos_1:3 in collected_cards
        analyze = await self.client.request(
            "POST",
            "/api/analyze",
            headers=self.user_a_headers,
            json_body={
                "record_id": "rec-a-1",
                "version": 1,
                "request_id": "req-1",
                "text": "햇살이 따뜻해서 기분이 아주 좋았다.",
            },
        )
        self.assertEqual(analyze.status_code, 200)
        self.assertEqual(analyze.json()["card_key"], "pos_1:3")

        cards = (await self.client.request("GET", "/api/cards", headers=self.user_a_headers)).json()
        self.assertEqual(cards["unlocked_count"], 1)
        self.assertEqual(cards["cards"][0]["card_key"], "pos_1:3")
        self.assertEqual(cards["cards"][0]["collect_count"], 1)

        # Check delete impact & 2-step deletion enforcement
        impact = (
            await self.client.request(
                "GET",
                "/api/records/rec-a-1/delete-impact",
                headers=self.user_a_headers,
            )
        ).json()
        self.assertTrue(impact["has_card_unlock"])
        self.assertTrue(impact["will_relock_card"])
        self.assertEqual(impact["card_key"], "pos_1:3")

        unconfirmed_del = await self.client.request(
            "DELETE",
            "/api/records/rec-a-1",
            headers=self.user_a_headers,
        )
        self.assertEqual(unconfirmed_del.status_code, 409)
        self.assertEqual(unconfirmed_del.json()["code"], "CARD_UNLOCK_CONFIRM_REQUIRED")

        confirmed_del = await self.client.request(
            "DELETE",
            "/api/records/rec-a-1?confirm_card_deletion=true",
            headers=self.user_a_headers,
        )
        self.assertEqual(confirmed_del.status_code, 200)
        self.assertTrue(confirmed_del.json()["deleted_card_unlock"])
        self.assertEqual(confirmed_del.json()["relocked_card_key"], "pos_1:3")

        cards_after = (
            await self.client.request("GET", "/api/cards", headers=self.user_a_headers)
        ).json()
        self.assertEqual(cards_after["unlocked_count"], 0)

    async def test_max_100_records_per_account_and_import(self) -> None:
        entries = [
            {
                "record_id": f"imp-{i}",
                "text": f"기록 내용 {i}",
                "record_date": "2026-11-17",
                "favorite": i % 2 == 0,
            }
            for i in range(100)
        ]
        imp = await self.client.request(
            "POST",
            "/api/records/import",
            headers=self.user_a_headers,
            json_body={"entries": entries},
        )
        self.assertEqual(imp.status_code, 200)
        self.assertEqual(imp.json()["added"], 100)
        self.assertEqual(imp.json()["max_records"], 100)

        overflow = await self.client.request(
            "POST",
            "/api/records",
            headers=self.user_a_headers,
            json_body={
                "record_id": "rec-101",
                "text": "101번째 기록",
                "record_date": "2026-11-17",
            },
        )
        self.assertEqual(overflow.status_code, 409)
        self.assertEqual(overflow.json()["code"], "MAX_RECORDS_REACHED")

    async def test_analysis_rejects_wrong_body_and_version(self) -> None:
        created = await self.client.request(
            "POST", "/api/records", headers=self.user_a_headers,
            json_body={"record_id": "guarded", "text": "원문입니다.", "record_date": "2026-11-29"},
        )
        self.assertEqual(created.status_code, 201)
        for version, text, code in (
            (2, "원문입니다.", "RECORD_VERSION_CONFLICT"),
            (1, "다른 원문입니다.", "RECORD_TEXT_MISMATCH"),
        ):
            result = await self.client.request(
                "POST", "/api/analyze", headers=self.user_a_headers,
                json_body={"record_id": "guarded", "version": version,
                           "text": text, "request_id": "guard"},
            )
            self.assertEqual(result.status_code, 409)
            self.assertEqual(result.json()["code"], code)
        self.mock_predictor.predict_record.assert_not_called()

    async def test_update_rejects_stale_expected_version(self) -> None:
        await self.client.request(
            "POST", "/api/records", headers=self.user_a_headers,
            json_body={"record_id": "guarded", "text": "원문입니다.", "record_date": "2026-11-29"},
        )
        for expected, status in ((1, 200), (1, 409)):
            result = await self.client.request(
                "PUT", "/api/records/guarded", headers=self.user_a_headers,
                json_body={"text": "새 원문입니다.", "expected_version": expected},
            )
            self.assertEqual(result.status_code, status)

    async def test_same_day_creation_requires_updating_existing_record(self) -> None:
        for record_id, expected in (("day-first",201),("day-second",409)):
            response = await self.client.request("POST", "/api/records", headers=self.user_a_headers,
                json_body={"record_id":record_id,"text":"하루의 기록", "record_date":"2026-11-29"})
            self.assertEqual(response.status_code,expected)
        self.assertEqual(response.json()["code"],"RECORD_DATE_CONFLICT")

    async def test_stale_session_cannot_overwrite_a_new_record_version(self) -> None:
        from sqlalchemy import select
        from sqlalchemy.orm.exc import StaleDataError
        from backend.app.db.models import DiaryRecord
        from backend.app.db.session import get_session_factory

        await self.client.request(
            "POST", "/api/records", headers=self.user_a_headers,
            json_body={"record_id": "guarded", "text": "원문입니다.", "record_date": "2026-11-29"},
        )
        with get_session_factory()() as older, get_session_factory()() as newer:
            stale = older.scalar(select(DiaryRecord).where(DiaryRecord.client_record_id == "guarded"))
            current = newer.get(DiaryRecord, stale.id)
            current.text = "새 원문입니다."
            current.version += 1
            newer.commit()
            stale.analysis_status = "error"
            with self.assertRaises(StaleDataError):
                older.commit()
            older.rollback()

    async def test_import_rejects_duplicate_record_ids_within_batch_and_maps_integrity_error(self) -> None:
        from sqlalchemy.exc import IntegrityError

        dup_batch = await self.client.request(
            "POST",
            "/api/records/import",
            headers=self.user_a_headers,
            json_body={
                "entries": [
                    {"record_id": "batch-dup", "text": "첫 항목", "record_date": "2026-11-20"},
                    {"record_id": "batch-dup", "text": "첫 항목", "record_date": "2026-11-20"},
                ]
            },
        )
        self.assertEqual(dup_batch.status_code, 409)
        self.assertEqual(dup_batch.json()["code"], "DUPLICATE_RECORD_ID")
        self.assertEqual(dup_batch.json()["duplicate_record_ids"], ["batch-dup"])

        listed = (await self.client.request("GET", "/api/records", headers=self.user_a_headers)).json()
        self.assertEqual(listed["total_count"], 0)

        with patch(
            "backend.app.api.records.import_records",
            side_effect=IntegrityError("INSERT", {}, Exception("uq_diary_user_client_record_id")),
        ):
            constraint_resp = await self.client.request(
                "POST",
                "/api/records/import",
                headers=self.user_a_headers,
                json_body={
                    "entries": [
                        {"record_id": "race-dup", "text": "동시 이관", "record_date": "2026-11-21"}
                    ]
                },
            )
        self.assertEqual(constraint_resp.status_code, 409)
        self.assertEqual(constraint_resp.json()["code"], "DUPLICATE_RECORD_ID")

    async def test_recompute_collected_card_handles_insert_race_without_500_or_count_drift(self) -> None:
        from sqlalchemy import select
        from backend.app.db.models import CollectedCard, DiaryRecord, User
        from backend.app.db.session import get_session_factory
        from backend.app.services.record_service import recompute_collected_card

        for idx, day in ((1, "2026-11-20"), (2, "2026-11-21")):
            resp = await self.client.request(
                "POST",
                "/api/records",
                headers=self.user_a_headers,
                json_body={
                    "record_id": f"race-card-{idx}",
                    "text": f"같은 카드 해금 {idx}",
                    "record_date": day,
                },
            )
            self.assertEqual(resp.status_code, 201)

        # Session 1 analyzes record 1 normally -> creates CollectedCard(pos_1:3, collect_count=1)
        a1 = await self.client.request(
            "POST",
            "/api/analyze",
            headers=self.user_a_headers,
            json_body={
                "record_id": "race-card-1",
                "version": 1,
                "request_id": "req-race-1",
                "text": "같은 카드 해금 1",
            },
        )
        self.assertEqual(a1.status_code, 200)

        # Simulate lookup-then-insert race inside recompute_collected_card:
        # first SELECT on CollectedCard returns None while the row already exists in DB,
        # forcing the INSERT to hit uq_collected_card_user_key inside the savepoint.
        with get_session_factory()() as db:
            user = db.scalar(select(User).where(User.login_id == "usera"))
            rec2 = db.scalar(
                select(DiaryRecord).where(
                    DiaryRecord.user_id == user.id,
                    DiaryRecord.client_record_id == "race-card-2",
                )
            )
            rec2.analysis_status = "valid"
            rec2.card_key = "pos_1:3"
            rec2.dominant_emotion = "pos_1"
            rec2.card_stage = 3
            db.flush()

            real_scalar = db.scalar
            calls = 0

            def raced_scalar(stmt, *args, **kwargs):
                nonlocal calls
                if "collected_cards" in str(stmt):
                    calls += 1
                    if calls == 1:
                        return None
                return real_scalar(stmt, *args, **kwargs)

            with patch.object(db, "scalar", side_effect=raced_scalar):
                relocked = recompute_collected_card(db, user.id, "pos_1:3")
            self.assertFalse(relocked)
            db.commit()

            card = db.scalar(
                select(CollectedCard).where(
                    CollectedCard.user_id == user.id,
                    CollectedCard.card_key == "pos_1:3",
                )
            )
            self.assertIsNotNone(card)
            self.assertEqual(card.collect_count, 2)

    async def test_analyze_during_concurrent_edit_delete_and_delete_all_returns_clean_status(self) -> None:
        # 1. Edit occurs while predict_record is running -> 409 RECORD_VERSION_CONFLICT, v2 preserved
        await self.client.request(
            "POST",
            "/api/records",
            headers=self.user_a_headers,
            json_body={
                "record_id": "mid-edit",
                "text": "초기 원문",
                "record_date": "2026-11-22",
            },
        )

        from sqlalchemy import select
        from backend.app.db.models import DiaryRecord
        from backend.app.db.session import get_session_factory

        default_pred = self.mock_predictor.predict_record.return_value

        def edit_during_inference(_text: str) -> dict[str, object]:
            with get_session_factory()() as concurrent_db:
                row = concurrent_db.scalar(
                    select(DiaryRecord).where(DiaryRecord.client_record_id == "mid-edit")
                )
                row.text = "분석 도중 수정된 원문"
                row.version += 1
                row.analysis_status = "pending"
                concurrent_db.commit()
            return default_pred

        self.mock_predictor.predict_record.side_effect = edit_during_inference
        conflict_resp = await self.client.request(
            "POST",
            "/api/analyze",
            headers=self.user_a_headers,
            json_body={
                "record_id": "mid-edit",
                "version": 1,
                "request_id": "req-mid-edit",
                "text": "초기 원문",
            },
        )
        self.assertEqual(conflict_resp.status_code, 409)
        self.assertEqual(conflict_resp.json()["code"], "RECORD_VERSION_CONFLICT")
        self.assertEqual(conflict_resp.json()["request_id"], "req-mid-edit")

        records_after_edit = (
            await self.client.request("GET", "/api/records", headers=self.user_a_headers)
        ).json()["records"]
        self.assertEqual(records_after_edit[0]["version"], 2)
        self.assertEqual(records_after_edit[0]["text"], "분석 도중 수정된 원문")
        self.assertEqual(records_after_edit[0]["analysis"]["status"], "pending")

        # 2. Single delete occurs while predict_record is running -> 404 RECORD_NOT_FOUND, card stays locked
        def delete_during_inference(_text: str) -> dict[str, object]:
            with get_session_factory()() as concurrent_db:
                row = concurrent_db.scalar(
                    select(DiaryRecord).where(DiaryRecord.client_record_id == "mid-edit")
                )
                concurrent_db.delete(row)
                concurrent_db.commit()
            return default_pred

        self.mock_predictor.predict_record.side_effect = delete_during_inference
        deleted_resp = await self.client.request(
            "POST",
            "/api/analyze",
            headers=self.user_a_headers,
            json_body={
                "record_id": "mid-edit",
                "version": 2,
                "request_id": "req-mid-del",
                "text": "분석 도중 수정된 원문",
            },
        )
        self.assertEqual(deleted_resp.status_code, 404)
        self.assertEqual(deleted_resp.json()["code"], "RECORD_NOT_FOUND")
        cards_after_del = (
            await self.client.request("GET", "/api/cards", headers=self.user_a_headers)
        ).json()
        self.assertEqual(cards_after_del["unlocked_count"], 0)

        # 3. Bulk delete-all occurs during truncated inference -> 404 RECORD_NOT_FOUND
        await self.client.request(
            "POST",
            "/api/records",
            headers=self.user_a_headers,
            json_body={
                "record_id": "mid-bulk",
                "text": "전체 삭제 직전 원문",
                "record_date": "2026-11-23",
            },
        )

        def delete_all_during_truncated(_text: str) -> dict[str, object]:
            from sqlalchemy import delete as sql_delete
            with get_session_factory()() as concurrent_db:
                concurrent_db.execute(sql_delete(DiaryRecord))
                concurrent_db.commit()
            return {"model_version": "test-9class-v1", "truncated": True, "probabilities": None}

        self.mock_predictor.predict_record.side_effect = delete_all_during_truncated
        bulk_resp = await self.client.request(
            "POST",
            "/api/analyze",
            headers=self.user_a_headers,
            json_body={
                "record_id": "mid-bulk",
                "version": 1,
                "request_id": "req-mid-bulk",
                "text": "전체 삭제 직전 원문",
            },
        )
        self.assertEqual(bulk_resp.status_code, 404)
        self.assertEqual(bulk_resp.json()["code"], "RECORD_NOT_FOUND")
        self.mock_predictor.predict_record.side_effect = None

