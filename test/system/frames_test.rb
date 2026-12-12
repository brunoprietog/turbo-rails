# frozen_string_literal: true

require "application_system_test_case"

class FramesTest < ApplicationSystemTestCase
  test "promoted frame visits preserve the page on back and forward" do
    visit tabs_path

    assert_selector 'head [data-turbo-track="reload"]', visible: :all
    assert_selector "#tabs p", text: "Tab one content"
    assert_current_path tabs_path

    click_on "Tab two"

    assert_selector "#tabs p", text: "Tab two content"
    assert_current_path tab_path("two")

    page.go_back

    assert_selector "#tabs p", text: "Tab one content"
    assert_current_path tabs_path
    assert_selector "h1", text: "Tabs"

    page.go_forward

    assert_selector "#tabs p", text: "Tab two content"
    assert_current_path tab_path("two")
    assert_selector "h1", text: "Tabs"
  end
end
