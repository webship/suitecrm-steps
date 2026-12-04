@lists
Feature: The case list and its search
  The case list shows the cases of the security groups a user is in; its search finds a case by the start of its
  subject.

  Scenario: The list shows a new case and the user's own cases, not the other group's
    Given there is a case "Webship test list"
    And I am a logged in user with the "developer" user
    When I open the case list
    Then the case list should show "Webship test list"
    And the case list should show "Exported reports have no date"
    And the case list should not show "The release checklist of the site"

  Scenario: A search finds the cases of the user's security groups
    Given I am a logged in user with the "developer" user
    When I search the cases for "Export"
    Then the case list should show "Exported reports have no date"
    And the case list should not show "The login page does not keep the user name"
    When I search the cases for "The release"
    Then the case list should be empty
    When I search the cases for "Webship nothing matches this"
    Then the case list should be empty
    When I open the case list
    Then the case list should show "The upload error page has no way back"
