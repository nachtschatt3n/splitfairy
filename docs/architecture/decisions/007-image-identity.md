# 007. Immutable image content

**Status** Accepted. Trip photo identifiers already use immutable caching and normalized receipt upload pages use exclusive creation.

Once an image identifier is published, keep its image bytes stable. Associate additional or replacement images with distinct identifiers. Changing review data is a metadata operation. Apply trip membership and deletion rules to access to the underlying files. Receipt merge currently copies source pages into the target receipt and removes source records and pages.
