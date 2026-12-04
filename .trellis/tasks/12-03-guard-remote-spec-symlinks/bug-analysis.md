# Remote spec installation bug analysis

The immediate cause was an implicit filesystem assumption: `existsSync` treats a dangling link as absent, while `copyFile` and recursive path operations follow destination aliases. Source links were also followed. Separate fresh, append, overwrite, HTTP, and Git paths made the same assumption in different places. Init then inferred ownership from directory snapshots and could generate default specs after a failed or skipped remote operation.

The earlier package-baseline fix guarded only a package root before an append. It did not address nested destination links, source links, fresh downloads, Git copies, fallback-generated guides, or partial failures. Registry update had another independent write phase even though its download goes through a temporary directory. The follow-up converges both download backends on a shared installer, returns actual successful writes to the receipt, checks generic monorepo spec destinations after remote operations, and checks registry update paths before planning and again before application.

Regression tests exercise both backends, link types, skip and overwrite races, failure/rollback, fallback behavior, and receipt ownership. The filesystem code-spec records the contract. Its project-specific `filesystem-safety.md` has no matching generated generic spec template, so there is no template twin to update.

The remaining pathname race requires descriptor-relative directory operations or another enforceable filesystem boundary; repeated `lstat`, exclusive file creation, and root identity checks are not sufficient to promise hostile-writer safety. The independent generic template writer and external archive extractor are not fully sandboxed by this fix.
