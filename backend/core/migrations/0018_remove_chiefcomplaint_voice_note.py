import logging

from django.core.files.storage import default_storage
from django.db import migrations

logger = logging.getLogger(__name__)


def delete_voice_note_files(apps, schema_editor):
    ChiefComplaint = apps.get_model("core", "ChiefComplaint")
    for complaint in ChiefComplaint.objects.exclude(voice_note="").exclude(voice_note__isnull=True):
        try:
            default_storage.delete(complaint.voice_note.name)
        except Exception:
            logger.warning("Could not delete voice note file %s", complaint.voice_note.name, exc_info=True)


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0017_notification'),
    ]

    operations = [
        migrations.RunPython(delete_voice_note_files, migrations.RunPython.noop),
        migrations.RemoveField(
            model_name='chiefcomplaint',
            name='voice_note',
        ),
    ]
