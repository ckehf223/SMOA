package com.smoa.program.memory;

import java.util.List;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;

import com.smoa.program.MenuGroupRepository;
import com.smoa.program.MenuLayout.Group;

@Repository
@Profile("local-memory")
public class MemoryMenuGroupRepository implements MenuGroupRepository {
    private volatile List<Group> groups;
    private final ConcurrentHashMap<String, List<String>> favorites = new ConcurrentHashMap<>();

    @Override
    public List<String> favorites(String accountId) {
        return favorites.getOrDefault(accountId, List.of());
    }

    @Override
    public void saveFavorites(String accountId, List<String> keys) {
        favorites.put(accountId, List.copyOf(keys));
    }

    @Override
    public Optional<List<Group>> find() {
        return Optional.ofNullable(groups);
    }

    @Override
    public void save(List<Group> groups) {
        this.groups = List.copyOf(groups);
    }
}
