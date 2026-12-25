# Retrospective

- The review of the whole app before 1.0 found faults that the reviews of single releases had missed. It should have come earlier, and it belongs before every major release.
- The recovery drill and the backup alert were done while other work went on. The observation started again with v0.24.2, because the nightly run found a fault in v0.24.1, and that delayed this release by a day. The nightly run now belongs to the observation.
- A review of the documents by someone who reads them for the first time found an install command that still named v0.2.0. Every release now needs a check that the README names the current version.
- Two criteria were waived and are marked as not met. A rollback in production has still not been tried.
