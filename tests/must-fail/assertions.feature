@must-fail
Feature: Assertions that must fail
  Each scenario asserts something that is not true on the test site: its last step must fail with the message its
  description announces, and a hint. The scenarios only read; tests/check-must-fail.js runs them.

  Scenario: A session that is not the account named
    Fails with: Expected the session to be "Owner Test", but it is "Developer Test".
    Given I am a logged in user with the "developer" user
    Then I should be logged in as "Owner Test"

  Scenario: A session when nobody is logged in
    Fails with: Expected the session to be "Developer Test", but nobody is logged in.
    Given I am not logged in
    Then I should be logged in as "Developer Test"

  Scenario: A logged in session is not a visitor's
    Fails with: Expected nobody to be logged in, but the session is "Developer Test"'s.
    Given I am a logged in user with the "developer" user
    Then I should not be logged in

  Scenario: A status the case is not in
    Fails with: Expected the case to be "Closed", but it is "Assigned".
    Given I am a logged in user with the "developer" user
    When I open the case "The login page does not keep the user name"
    Then the status of the case should be "Closed"

  Scenario: An assignee the case does not have
    Fails with: Expected the case to be assigned to Owner Test, but it is "Developer Test".
    Given I am a logged in user with the "owner" user
    When I open the case "The login page does not keep the user name"
    Then the case should be assigned to "Owner Test"

  Scenario: A case that is assigned
    Fails with: Expected nobody to be assigned the case, but it is Developer Test.
    Given I am a logged in user with the "owner" user
    When I open the case "The login page does not keep the user name"
    Then the case should not be assigned

  Scenario: An update the thread does not hold
    Fails with: Expected the case's thread to show the update "Nobody wrote this" by Owner Test
    Given I am a logged in user with the "developer" user
    When I open the case "The login page does not keep the user name"
    Then the case should show the update "Nobody wrote this" by "Owner Test"

  Scenario: A case the user may change
    Fails with: Expected the case to offer no change, but it offers its Edit.
    Given I am a logged in user with the "developer" user
    When I open the case "The login page does not keep the user name"
    Then I should not be able to change the case

  Scenario: A case the user may open
    Fails with: Expected the case #
    Given I am a logged in user with the "developer" user
    Then I should be refused the case "Exported reports have no date"

  Scenario: A list that does not show a case
    Fails with: Expected the case list to show "The release checklist of the site", but it shows
    Given I am a logged in user with the "developer" user
    When I open the case list
    Then the case list should show "The release checklist of the site"

  Scenario: A list that is not empty
    Fails with: Expected the case list to be empty, but it shows
    Given I am a logged in user with the "developer" user
    When I search the cases for "Export"
    Then the case list should be empty

  Scenario: A case that is not there
    Fails with: There is no case "Webship nothing has this name" the managing user can find.
    Given I am a logged in user with the "developer" user
    When I open the case "Webship nothing has this name"
