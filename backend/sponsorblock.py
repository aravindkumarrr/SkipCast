import httpx

from .models import Segment

CATEGORIES = {"sponsor": "sponsor", "selfpromo": "self_promo_cta", "interaction": "self_promo_cta", "intro": "intro_outro_filler", "outro": "intro_outro_filler"}


async def lookup(vid):
    async with httpx.AsyncClient(timeout=6) as client:
        response = await client.get("https://sponsor.ajay.app/api/skipSegments", params={"videoID": vid, "categories": '["sponsor","selfpromo","interaction","intro","outro"]', "actionTypes": '["skip"]'})
        if response.status_code == 404:
            return []
        response.raise_for_status()
        result = []
        for row in response.json():
            start, end = row["segment"]
            if end > start >= 0 and row["category"] in CATEGORIES:
                result.append(Segment(start=start, end=end, category=CATEGORIES[row["category"]], confidence=.95, source="sponsorblock", reason=f"SponsorBlock community marker ({row['category']}).", id=row.get("UUID", "")))
        return result

