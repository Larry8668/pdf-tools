"""PDF and image utility functions."""

from file_kit.compress import compress_pdf
from file_kit.compress_image import compress_image
from file_kit.compress_video import compress_video
from file_kit.edit_text import edit_text
from file_kit.image_pad import pad_image_to_square
from file_kit.merge import merge_files, merge_pdfs, merge_two_pdfs
from file_kit.redact import redact_pdf
from file_kit.redact_area import PageArea, redact_areas
from file_kit.remove_bg import remove_backgrounds
from file_kit.remove_pages import parse_page_ranges, remove_pages
from file_kit.render_page import render_page

__all__ = [
    "PageArea",
    "compress_pdf",
    "compress_image",
    "compress_video",
    "edit_text",
    "pad_image_to_square",
    "merge_files",
    "merge_pdfs",
    "merge_two_pdfs",
    "parse_page_ranges",
    "redact_pdf",
    "redact_areas",
    "remove_backgrounds",
    "remove_pages",
    "render_page",
]
