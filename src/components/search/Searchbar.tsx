import React from "react";
import { TextInput } from "react-native";
import { colors, surfaces } from "../ui/theme";

interface SearchbarProps {
  search: string;
  placeholder: string;
  onSearchChange: (text: string) => void;
  onFocus?: () => void;
}

export default function Searchbar({
  search,
  placeholder,
  onSearchChange,
  onFocus,
}: SearchbarProps) {
  return (
    <TextInput
      style={surfaces.input}
      placeholderTextColor={colors.muted}
      accessibilityLabel={placeholder}
      placeholder={placeholder}
      autoCapitalize="none"
      autoCorrect={false}
      value={search}
      onChangeText={onSearchChange}
      onFocus={onFocus}
    />
  );
}
