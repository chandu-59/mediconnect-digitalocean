from rest_framework import serializers
from rest_framework.response import Response


class SearchQuerySerializer(serializers.Serializer):
    page = serializers.IntegerField(min_value=1, default=1)
    page_size = serializers.IntegerField(min_value=1, max_value=50, default=20)
    search = serializers.CharField(max_length=254, allow_blank=True, default="")


def page_response(queryset, query, serializer, *, count=None, **extra):
    """Slice before evaluating related objects. Clamp if a write removed the last page."""
    if count is None:
        count = queryset.count()
    size = query["page_size"]
    pages = max(1, (count + size - 1) // size)
    page = min(query["page"], pages)
    start = (page - 1) * size
    results = serializer(queryset[start:start + size], many=True).data if count else []
    return Response({
        "results": results, "page": page, "pages": pages, "count": count, **extra,
    }, headers={"Cache-Control": "private, no-store"})
