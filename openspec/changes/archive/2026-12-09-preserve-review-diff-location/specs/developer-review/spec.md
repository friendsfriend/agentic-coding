## ADDED Requirements

### Requirement: Persistent frozen diff location
The review diff SHALL use its existing fixed header to identify the file and the selected hunk and line when anchorable, or the actual comment target while editing, without changing the review workflow, shortcuts, focus handoff, or theme semantics.

#### Scenario: Long path in a narrow diff
- **WHEN** a long repository path and the active location compete for header space
- **THEN** the header SHALL prioritize the distinguishing basename and active location over directories and optional diff counts
- **AND** when room permits, the header SHALL show the complete path

#### Scenario: Draft remains located
- **WHEN** a reviewer types into an anchored comment editor, including a recovered draft
- **THEN** the header SHALL keep the actual line or range target visible independently of the placeholder and patch scrolling
- **AND** outside the editor, independent paging SHALL NOT label the viewport as the selected location

#### Scenario: No anchorable hunk
- **WHEN** the file has no anchorable hunk
- **THEN** the header SHALL identify the file without inventing a target
